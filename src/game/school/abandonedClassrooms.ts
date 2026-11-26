import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MaterialLibrary } from '../materials/materialLibrary';
import { AABBCollider, FLOOR_HEIGHT, GraphicsQuality, NavNode } from '../types';
import {
  DoorSpawnSpec,
  KeycardSpawnSpec,
  LockerSpawnSpec,
} from './schoolLayout';

export interface ExistingDeskAnchor {
  x: number;
  y: number;
  z: number;
  ry: number;
  topY: number;
  halfW: number;
  halfD: number;
  hasBuiltInSeat: boolean;
}

export interface AbandonedClassroomsInput {
  root: THREE.Group;
  mats: MaterialLibrary;
  quality: GraphicsQuality;
  isSoftwareGl: boolean;
  colliders?: AABBCollider[];
  doors?: DoorSpawnSpec[];
  lockers?: LockerSpawnSpec[];
  keycards?: KeycardSpawnSpec[];
  navNodes?: Map<string, NavNode>;
  existingDesks?: ExistingDeskAnchor[];
  existingChairPositions?: Array<{ x: number; floor: 1 | 2 | 3; z: number }>;
  track: <T extends THREE.BufferGeometry>(g: T) => T;
  highShadowCasters: THREE.Object3D[];
}

interface ClassroomSpec {
  id: string;
  floor: 1 | 2 | 3;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Direction students face (desk front = -Z rotated by ry, student sits on +Z side) */
  deskRy: number;
  /** Desired count of extra standalone student desks to try adding */
  extraDesks: number;
  /** Extra loose overturned/displaced chairs near room corners or open areas */
  extraLooseChairs: number;
  /** Dirt/grime floor patches count */
  grimeCount: number;
  /** Scattered flat papers + crumpled balls count */
  paperClusters: number;
}

const CLASSROOMS: ClassroomSpec[] = [
  // Floor 1
  { id: 'c101', floor: 1, minX: -70, maxX: -56, minZ: 0, maxZ: 14.5, deskRy: Math.PI / 2, extraDesks: 4, extraLooseChairs: 3, grimeCount: 6, paperClusters: 7 },
  { id: 'c102', floor: 1, minX: 56, maxX: 70, minZ: 0, maxZ: 14.5, deskRy: -Math.PI / 2, extraDesks: 4, extraLooseChairs: 3, grimeCount: 6, paperClusters: 7 },
  { id: 'c103', floor: 1, minX: -35, maxX: -21, minZ: -5.5, maxZ: 2.2, deskRy: Math.PI / 2, extraDesks: 4, extraLooseChairs: 2, grimeCount: 5, paperClusters: 6 },

  // Floor 2
  { id: 'c201', floor: 2, minX: -15, maxX: 0, minZ: 20.5, maxZ: 50, deskRy: Math.PI, extraDesks: 6, extraLooseChairs: 4, grimeCount: 8, paperClusters: 9 },
  { id: 'c202', floor: 2, minX: 0, maxX: 15, minZ: 20.5, maxZ: 50, deskRy: Math.PI, extraDesks: 6, extraLooseChairs: 4, grimeCount: 8, paperClusters: 9 },
  { id: 'c203', floor: 2, minX: -70, maxX: -56, minZ: 0, maxZ: 14.5, deskRy: Math.PI / 2, extraDesks: 4, extraLooseChairs: 3, grimeCount: 6, paperClusters: 7 },
  { id: 'c204', floor: 2, minX: 56, maxX: 70, minZ: 0, maxZ: 14.5, deskRy: -Math.PI / 2, extraDesks: 4, extraLooseChairs: 3, grimeCount: 6, paperClusters: 7 },
  { id: 'c205', floor: 2, minX: 21, maxX: 32.8, minZ: 20.5, maxZ: 33.0, deskRy: Math.PI, extraDesks: 2, extraLooseChairs: 2, grimeCount: 5, paperClusters: 6 },
  { id: 'c206', floor: 2, minX: 38.2, maxX: 50, minZ: 20.5, maxZ: 33.0, deskRy: Math.PI, extraDesks: 2, extraLooseChairs: 2, grimeCount: 5, paperClusters: 6 },
  { id: 'sem2a', floor: 2, minX: 21, maxX: 35.5, minZ: 37.5, maxZ: 50, deskRy: Math.PI, extraDesks: 2, extraLooseChairs: 2, grimeCount: 5, paperClusters: 6 },
  { id: 'sem2b', floor: 2, minX: 35.5, maxX: 50, minZ: 37.5, maxZ: 50, deskRy: Math.PI, extraDesks: 2, extraLooseChairs: 2, grimeCount: 5, paperClusters: 6 },
  { id: 'fac2', floor: 2, minX: -35, maxX: -21, minZ: -5.5, maxZ: 2.2, deskRy: Math.PI / 2, extraDesks: 2, extraLooseChairs: 2, grimeCount: 4, paperClusters: 5 },
  { id: 'mus2', floor: 2, minX: 21, maxX: 35, minZ: -5.5, maxZ: 4.5, deskRy: -Math.PI / 2, extraDesks: 3, extraLooseChairs: 2, grimeCount: 5, paperClusters: 6 },
  { id: 'bio2', floor: 2, minX: -50, maxX: -21, minZ: 20.5, maxZ: 50, deskRy: Math.PI, extraDesks: 4, extraLooseChairs: 3, grimeCount: 8, paperClusters: 9 },

  // Floor 3
  { id: 'c305', floor: 3, minX: -70, maxX: -56, minZ: 0, maxZ: 14.5, deskRy: Math.PI / 2, extraDesks: 4, extraLooseChairs: 3, grimeCount: 6, paperClusters: 7 },
  { id: 'c306', floor: 3, minX: 56, maxX: 70, minZ: 0, maxZ: 14.5, deskRy: -Math.PI / 2, extraDesks: 4, extraLooseChairs: 3, grimeCount: 6, paperClusters: 7 },
  { id: 'c307', floor: 3, minX: 21, maxX: 35, minZ: -5.5, maxZ: 4.5, deskRy: -Math.PI / 2, extraDesks: 4, extraLooseChairs: 3, grimeCount: 5, paperClusters: 6 },
  { id: 'iso3', floor: 3, minX: -35, maxX: -21, minZ: -5.5, maxZ: 2.2, deskRy: Math.PI / 2, extraDesks: 2, extraLooseChairs: 2, grimeCount: 4, paperClusters: 5 },
  { id: 'c308', floor: 3, minX: 21, maxX: 32.8, minZ: 20.5, maxZ: 33.0, deskRy: Math.PI, extraDesks: 2, extraLooseChairs: 2, grimeCount: 5, paperClusters: 6 },
  { id: 'c309', floor: 3, minX: 38.2, maxX: 50, minZ: 20.5, maxZ: 33.0, deskRy: Math.PI, extraDesks: 2, extraLooseChairs: 2, grimeCount: 5, paperClusters: 6 },
  { id: 'lec304a', floor: 3, minX: 21, maxX: 35.5, minZ: 37.5, maxZ: 50, deskRy: Math.PI, extraDesks: 2, extraLooseChairs: 2, grimeCount: 5, paperClusters: 6 },
  { id: 'lec304b', floor: 3, minX: 35.5, maxX: 50, minZ: 37.5, maxZ: 50, deskRy: Math.PI, extraDesks: 2, extraLooseChairs: 2, grimeCount: 5, paperClusters: 6 },
  { id: 'art3', floor: 3, minX: -15, maxX: 0, minZ: 20.5, maxZ: 50, deskRy: Math.PI, extraDesks: 6, extraLooseChairs: 4, grimeCount: 8, paperClusters: 9 },
  { id: 'comp3', floor: 3, minX: 0, maxX: 15, minZ: 20.5, maxZ: 50, deskRy: Math.PI, extraDesks: 6, extraLooseChairs: 4, grimeCount: 8, paperClusters: 9 },
  { id: 'chem3', floor: 3, minX: -50, maxX: -21, minZ: 20.5, maxZ: 50, deskRy: Math.PI, extraDesks: 4, extraLooseChairs: 3, grimeCount: 8, paperClusters: 9 },
  { id: 'phys3', floor: 3, minX: -50, maxX: -21, minZ: -50, maxZ: -20.5, deskRy: 0, extraDesks: 4, extraLooseChairs: 3, grimeCount: 8, paperClusters: 9 },
];

interface HallwayZoneSpec {
  id: string;
  floor: 1 | 2 | 3;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  grimeCount: number;
  paperClusters: number;
  garbagePiles: number;
  maxHallFurniture: number;
}

const HALLWAYS: HallwayZoneSpec[] = [
  // Floor 1 Corridors & Foyer
  { id: 'h1_s_main', floor: 1, minX: -54, maxX: 54, minZ: 15.2, maxZ: 19.8, grimeCount: 22, paperClusters: 24, garbagePiles: 8, maxHallFurniture: 6 },
  { id: 'h1_n_main', floor: 1, minX: -54, maxX: 54, minZ: -19.8, maxZ: -15.2, grimeCount: 20, paperClusters: 22, garbagePiles: 8, maxHallFurniture: 6 },
  { id: 'h1_ow', floor: 1, minX: -55.2, maxX: -50.8, minZ: -17.0, maxZ: 17.0, grimeCount: 10, paperClusters: 11, garbagePiles: 4, maxHallFurniture: 3 },
  { id: 'h1_oe', floor: 1, minX: 50.8, maxX: 55.2, minZ: -17.0, maxZ: 17.0, grimeCount: 10, paperClusters: 11, garbagePiles: 4, maxHallFurniture: 3 },
  { id: 'h1_w_annex', floor: 1, minX: -20.2, maxX: -15.8, minZ: -17.0, maxZ: 46.0, grimeCount: 14, paperClusters: 15, garbagePiles: 5, maxHallFurniture: 4 },
  { id: 'h1_e_annex', floor: 1, minX: 15.8, maxX: 20.2, minZ: -17.0, maxZ: 46.0, grimeCount: 14, paperClusters: 15, garbagePiles: 5, maxHallFurniture: 4 },
  { id: 'h1_mw', floor: 1, minX: -40.2, maxX: -35.8, minZ: -14.0, maxZ: 14.0, grimeCount: 8, paperClusters: 9, garbagePiles: 3, maxHallFurniture: 2 },
  { id: 'h1_me', floor: 1, minX: 35.8, maxX: 40.2, minZ: -14.0, maxZ: 14.0, grimeCount: 8, paperClusters: 9, garbagePiles: 3, maxHallFurniture: 2 },
  { id: 'h1_rec_foyer', floor: 1, minX: -14.0, maxX: 14.0, minZ: 21.0, maxZ: 47.0, grimeCount: 16, paperClusters: 18, garbagePiles: 6, maxHallFurniture: 4 },
  { id: 'h1_atr', floor: 1, minX: -14.0, maxX: 14.0, minZ: -14.0, maxZ: 14.0, grimeCount: 12, paperClusters: 14, garbagePiles: 4, maxHallFurniture: 3 },

  // Floor 2 Corridors & Balcony
  { id: 'h2_s_main', floor: 2, minX: -54, maxX: 54, minZ: 15.2, maxZ: 19.8, grimeCount: 22, paperClusters: 24, garbagePiles: 8, maxHallFurniture: 6 },
  { id: 'h2_n_main', floor: 2, minX: -54, maxX: 54, minZ: -19.8, maxZ: -15.2, grimeCount: 20, paperClusters: 22, garbagePiles: 8, maxHallFurniture: 6 },
  { id: 'h2_ow', floor: 2, minX: -55.2, maxX: -50.8, minZ: -17.0, maxZ: 17.0, grimeCount: 10, paperClusters: 11, garbagePiles: 4, maxHallFurniture: 3 },
  { id: 'h2_oe', floor: 2, minX: 50.8, maxX: 55.2, minZ: -17.0, maxZ: 17.0, grimeCount: 10, paperClusters: 11, garbagePiles: 4, maxHallFurniture: 3 },
  { id: 'h2_w_annex', floor: 2, minX: -20.2, maxX: -15.8, minZ: -17.0, maxZ: 46.0, grimeCount: 14, paperClusters: 15, garbagePiles: 5, maxHallFurniture: 4 },
  { id: 'h2_e_annex', floor: 2, minX: 15.8, maxX: 20.2, minZ: -17.0, maxZ: 46.0, grimeCount: 14, paperClusters: 15, garbagePiles: 5, maxHallFurniture: 4 },
  { id: 'h2_mw', floor: 2, minX: -40.2, maxX: -35.8, minZ: -14.0, maxZ: 14.0, grimeCount: 8, paperClusters: 9, garbagePiles: 3, maxHallFurniture: 2 },
  { id: 'h2_me', floor: 2, minX: 35.8, maxX: 40.2, minZ: -14.0, maxZ: 14.0, grimeCount: 8, paperClusters: 9, garbagePiles: 3, maxHallFurniture: 2 },
  { id: 'h2_study_cross', floor: 2, minX: 22.0, maxX: 49.0, minZ: 33.4, maxZ: 37.0, grimeCount: 8, paperClusters: 10, garbagePiles: 4, maxHallFurniture: 2 },
  { id: 'h2_atr_balc', floor: 2, minX: -14.0, maxX: 14.0, minZ: -14.0, maxZ: 14.0, grimeCount: 12, paperClusters: 12, garbagePiles: 4, maxHallFurniture: 2 },

  // Floor 3 Corridors & Balcony
  { id: 'h3_s_main', floor: 3, minX: -54, maxX: 54, minZ: 15.2, maxZ: 19.8, grimeCount: 22, paperClusters: 24, garbagePiles: 8, maxHallFurniture: 6 },
  { id: 'h3_n_main', floor: 3, minX: -54, maxX: 54, minZ: -19.8, maxZ: -15.2, grimeCount: 20, paperClusters: 22, garbagePiles: 8, maxHallFurniture: 6 },
  { id: 'h3_ow', floor: 3, minX: -55.2, maxX: -50.8, minZ: -17.0, maxZ: 17.0, grimeCount: 10, paperClusters: 11, garbagePiles: 4, maxHallFurniture: 3 },
  { id: 'h3_oe', floor: 3, minX: 50.8, maxX: 55.2, minZ: -17.0, maxZ: 17.0, grimeCount: 10, paperClusters: 11, garbagePiles: 4, maxHallFurniture: 3 },
  { id: 'h3_w_annex', floor: 3, minX: -20.2, maxX: -15.8, minZ: -17.0, maxZ: 46.0, grimeCount: 14, paperClusters: 15, garbagePiles: 5, maxHallFurniture: 4 },
  { id: 'h3_e_annex', floor: 3, minX: 15.8, maxX: 20.2, minZ: -17.0, maxZ: 46.0, grimeCount: 14, paperClusters: 15, garbagePiles: 5, maxHallFurniture: 4 },
  { id: 'h3_mw', floor: 3, minX: -40.2, maxX: -35.8, minZ: -14.0, maxZ: 14.0, grimeCount: 8, paperClusters: 9, garbagePiles: 3, maxHallFurniture: 2 },
  { id: 'h3_me', floor: 3, minX: 35.8, maxX: 40.2, minZ: -14.0, maxZ: 14.0, grimeCount: 8, paperClusters: 9, garbagePiles: 3, maxHallFurniture: 2 },
  { id: 'h3_lec_cross', floor: 3, minX: 22.0, maxX: 49.0, minZ: 33.4, maxZ: 37.0, grimeCount: 8, paperClusters: 10, garbagePiles: 4, maxHallFurniture: 2 },
  { id: 'h3_atr_balc', floor: 3, minX: -14.0, maxX: 14.0, minZ: -14.0, maxZ: 14.0, grimeCount: 12, paperClusters: 12, garbagePiles: 4, maxHallFurniture: 2 },
];

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  const cx = ax + t * vx;
  const cz = az + t * vz;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

function computeRotatedGeometryMinY(
  geo: THREE.BufferGeometry,
  rx: number,
  ry: number,
  rz: number
): number {
  const pos = geo.attributes.position;
  const euler = new THREE.Euler(rx, ry, rz, 'XYZ');
  const v = new THREE.Vector3();
  let minY = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyEuler(euler);
    if (v.y < minY) minY = v.y;
  }
  return minY;
}

function createCrumpledPaperGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.056, 1);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n =
      Math.sin(v.x * 78 + v.y * 54) * 0.22 +
      Math.cos(v.z * 83 - v.x * 41) * 0.18;
    v.multiplyScalar(0.86 + n);
    v.y *= 0.72;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  g.computeBoundingBox();
  if (g.boundingBox) {
    g.translate(0, -g.boundingBox.min.y, 0);
  }
  return g;
}

function createGarbageBagGeometry(): THREE.BufferGeometry {
  const bag = new THREE.IcosahedronGeometry(0.28, 1);
  const pos = bag.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const wrinkle =
      Math.sin(v.x * 18 + v.z * 14) * 0.14 +
      Math.cos(v.y * 22 - v.x * 12) * 0.10;
    v.x *= 1.08 + wrinkle;
    v.z *= 1.05 - wrinkle * 0.6;
    // Bulge base and pinch top slightly like a tied trash sack
    if (v.y > 0.14) {
      v.x *= 0.52;
      v.z *= 0.52;
      v.y *= 1.18;
    } else if (v.y < 0) {
      v.y *= 0.52;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  bag.computeVertexNormals();
  bag.computeBoundingBox();
  if (bag.boundingBox) {
    bag.translate(0, -bag.boundingBox.min.y, 0);
  }
  return bag;
}

function createCrushedCanGeometry(): THREE.BufferGeometry {
  const can = new THREE.CylinderGeometry(0.036, 0.038, 0.12, 8, 2);
  can.rotateZ(Math.PI / 2);
  const pos = can.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (Math.abs(v.x) < 0.035) {
      v.y *= 0.62;
      v.z *= 1.18;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  can.computeVertexNormals();
  can.computeBoundingBox();
  if (can.boundingBox) {
    can.translate(0, -can.boundingBox.min.y, 0);
  }
  return can;
}

export function buildAbandonedClassroomDecor(input: AbandonedClassroomsInput): void {
  const {
    root,
    mats,
    quality,
    isSoftwareGl,
    colliders,
    doors = [],
    lockers = [],
    keycards = [],
    navNodes,
    existingDesks = [],
    existingChairPositions = [],
    track,
    highShadowCasters,
  } = input;

  const rng = makeRng(20261125);
  const dummy = new THREE.Object3D();

  // Build per-floor nav graph segments so no desk or chair can ever block any corridor/room path
  const navEdgesByFloor = new Map<1 | 2 | 3, Array<[number, number, number, number]>>([
    [1, []],
    [2, []],
    [3, []],
  ]);
  const navPtsByFloor = new Map<1 | 2 | 3, Array<[number, number]>>([
    [1, []],
    [2, []],
    [3, []],
  ]);
  if (navNodes) {
    const seenEdges = new Set<string>();
    navNodes.forEach((node) => {
      navPtsByFloor.get(node.floor)?.push([node.x, node.z]);
      for (const nbId of node.neighbors) {
        const nb = navNodes.get(nbId);
        if (!nb || nb.floor !== node.floor) continue;
        const key = node.id < nb.id ? `${node.id}|${nb.id}` : `${nb.id}|${node.id}`;
        if (seenEdges.has(key)) continue;
        seenEdges.add(key);
        navEdgesByFloor.get(node.floor)?.push([node.x, node.z, nb.x, nb.z]);
      }
    });
  }

  // Track placed solid footprints (desks + chairs) to guarantee zero chair-desk or chair-chair clipping
  interface PlacedFootprint {
    floor: 1 | 2 | 3;
    x: number;
    z: number;
    radius: number;
  }
  const placedFootprints: PlacedFootprint[] = [];
  for (const d of existingDesks) {
    const floor: 1 | 2 | 3 = d.y >= 8.5 ? 3 : d.y >= 3.8 ? 2 : 1;
    // Include built-in seat projection on +Z if deskGeo
    placedFootprints.push({
      floor,
      x: d.x + (d.hasBuiltInSeat ? Math.sin(d.ry) * 0.25 : 0),
      z: d.z + (d.hasBuiltInSeat ? Math.cos(d.ry) * 0.25 : 0),
      radius: Math.max(d.halfW, d.halfD) + (d.hasBuiltInSeat ? 0.35 : 0.12),
    });
  }
  for (const ch of existingChairPositions) {
    placedFootprints.push({ floor: ch.floor, x: ch.x, z: ch.z, radius: 0.48 });
  }

  const collidersByFloor = new Map<1 | 2 | 3, AABBCollider[]>([
    [1, []],
    [2, []],
    [3, []],
  ]);
  if (colliders) {
    for (const c of colliders) {
      if (!c.active || c.tag === 'floor') continue;
      if (c.minY <= 4.6 && c.maxY >= 0.05) collidersByFloor.get(1)!.push(c);
      if (c.minY <= 9.6 && c.maxY >= 5.05) collidersByFloor.get(2)!.push(c);
      if (c.minY <= 14.6 && c.maxY >= 10.05) collidersByFloor.get(3)!.push(c);
    }
  }

  const hasSolidFloorAt = (floor: 1 | 2 | 3, x: number, z: number): boolean => {
    // Stairwell & elevator shaft openings on all floors
    if (x >= -27.5 && x <= -22.2 && z >= 9.8 && z <= 16.0) return false; // Elevator shaft
    if (x >= -49.0 && x <= -41.5 && z >= -10.0 && z <= 17.0) return false; // West stair shaft
    if (x >= 41.5 && x <= 49.0 && z >= -10.0 && z <= 17.0) return false; // East stair shaft
    if (x >= -8.0 && x <= 8.0 && z >= -11.5 && z <= 11.5) return false; // Central Atrium stair/void

    if (floor === 2) {
      if (x >= -50.5 && x <= -20.5 && z >= -50.5 && z <= -20.0) return false; // Gym upper void
      if (x >= -15.5 && x <= 15.5 && z >= -50.5 && z <= -20.0) return false; // Courtyard upper void
      if (x >= -9.6 && x <= 9.6 && z >= -9.0 && z <= 9.0) return false; // Central Atrium void
    } else if (floor === 3) {
      if (x >= -9.6 && x <= 9.6 && z >= -9.0 && z <= 9.0) return false; // Central Atrium void
    }
    return true;
  };

  const isInsideBounds = (
    bounds: { floor: 1 | 2 | 3; minX: number; maxX: number; minZ: number; maxZ: number },
    x: number,
    z: number,
    margin: number
  ): boolean =>
    x >= bounds.minX + margin &&
    x <= bounds.maxX - margin &&
    z >= bounds.minZ + margin &&
    z <= bounds.maxZ - margin &&
    hasSolidFloorAt(bounds.floor, x, z);

  const isSpotClear = (
    room: { floor: 1 | 2 | 3; minX: number; maxX: number; minZ: number; maxZ: number },
    x: number,
    z: number,
    radius: number,
    navClearance: number,
    checkFootprints: boolean
  ): boolean => {
    if (!isInsideBounds(room, x, z, Math.max(0.42, radius + 0.22))) return false;

    const floorY = (room.floor - 1) * FLOOR_HEIGHT;

    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      const dFloor: 1 | 2 | 3 = d.y >= 8.5 ? 3 : d.y >= 3.8 ? 2 : 1;
      if (dFloor !== room.floor) continue;
      const dx = x - d.x;
      const dz = z - d.z;
      const minD = 2.35 + radius;
      if (dx * dx + dz * dz < minD * minD) return false;
    }

    for (let i = 0; i < keycards.length; i++) {
      const k = keycards[i];
      if (k.floor !== room.floor) continue;
      const dx = x - k.x;
      const dz = z - k.z;
      const minD = 2.55 + radius;
      if (dx * dx + dz * dz < minD * minD) return false;
    }

    for (let i = 0; i < lockers.length; i++) {
      const l = lockers[i];
      const lFloor: 1 | 2 | 3 = l.y >= 8.5 ? 3 : l.y >= 3.8 ? 2 : 1;
      if (lFloor !== room.floor) continue;
      const dx = x - l.x;
      const dz = z - l.z;
      const minD = 1.65 + radius;
      if (dx * dx + dz * dz < minD * minD) return false;
    }

    if (navClearance > 0) {
      const minNavSq = (navClearance + radius) * (navClearance + radius);
      const pts = navPtsByFloor.get(room.floor) ?? [];
      for (let i = 0; i < pts.length; i++) {
        const dx = x - pts[i][0];
        const dz = z - pts[i][1];
        if (dx * dx + dz * dz < minNavSq) return false;
      }
      const edges = navEdgesByFloor.get(room.floor) ?? [];
      for (let i = 0; i < edges.length; i++) {
        const [ax, az, bx, bz] = edges[i];
        if (pointToSegmentDistSq(x, z, ax, az, bx, bz) < minNavSq) return false;
      }
    }

    const fCols = collidersByFloor.get(room.floor) ?? [];
    for (let i = 0; i < fCols.length; i++) {
      const c = fCols[i];
      if (c.maxY <= floorY + 0.05 || c.minY >= floorY + 2.2) continue;
      if (
        x + radius > c.minX &&
        x - radius < c.maxX &&
        z + radius > c.minZ &&
        z - radius < c.maxZ
      ) {
        return false;
      }
    }

    if (checkFootprints) {
      for (let i = 0; i < placedFootprints.length; i++) {
        const fp = placedFootprints[i];
        if (fp.floor !== room.floor) continue;
        const minSum = fp.radius + radius;
        const dx = x - fp.x;
        const dz = z - fp.z;
        if (dx * dx + dz * dz < minSum * minSum) return false;
      }
    }

    return true;
  };

  // ---------------------------------------------------------------------------
  // 1. REALISTIC CLASSROOM DESKS (WOOD TOP + STEEL FRAME) & DETACHED CHAIRS
  // ---------------------------------------------------------------------------
  const soloDeskWoodTop = new THREE.BoxGeometry(1.08, 0.055, 0.62);
  soloDeskWoodTop.translate(0, 0.74, 0);
  const soloDeskShelf = new THREE.BoxGeometry(0.94, 0.025, 0.44);
  soloDeskShelf.translate(0, 0.56, 0);
  const soloDeskWoodGeo = track(mergeGeometries([soloDeskWoodTop, soloDeskShelf], false)!);
  soloDeskWoodTop.dispose();
  soloDeskShelf.dispose();

  const deskLegs: THREE.BufferGeometry[] = [];
  for (const sx of [-0.48, 0.48]) {
    for (const sz of [-0.25, 0.25]) {
      const leg = new THREE.BoxGeometry(0.048, 0.715, 0.048);
      leg.translate(sx, 0.3575, sz);
      deskLegs.push(leg);
    }
  }
  const soloDeskFrameGeo = track(mergeGeometries(deskLegs, false)!);
  deskLegs.forEach((g) => g.dispose());

  // Detailed classroom chair (seat + backrest + 4 legs flush at y = 0)
  const chSeat = new THREE.BoxGeometry(0.44, 0.045, 0.42);
  chSeat.translate(0, 0.44, 0);
  const chBack = new THREE.BoxGeometry(0.44, 0.34, 0.045);
  chBack.translate(0, 0.71, -0.19);
  const chParts: THREE.BufferGeometry[] = [chSeat, chBack];
  for (const sx of [-0.18, 0.18]) {
    for (const sz of [-0.17, 0.17]) {
      const l = new THREE.BoxGeometry(0.044, 0.43, 0.044);
      l.translate(sx, 0.215, sz);
      chParts.push(l);
    }
  }
  const schoolChairGeo = track(mergeGeometries(chParts, false)!);
  chParts.forEach((g) => g.dispose());

  interface DeskPlacement {
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
    floor: 1 | 2 | 3;
  }
  interface ChairPlacement {
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
  }

  const newDesks: DeskPlacement[] = [];
  const newChairs: ChairPlacement[] = [];
  const allDeskTops: ExistingDeskAnchor[] = [...existingDesks];

  const addDesk = (
    floor: 1 | 2 | 3,
    x: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    addCollider: boolean
  ) => {
    const floorY = (floor - 1) * FLOOR_HEIGHT;
    const minY = Math.min(
      computeRotatedGeometryMinY(soloDeskWoodGeo, rx, ry, rz),
      computeRotatedGeometryMinY(soloDeskFrameGeo, rx, ry, rz)
    );
    const baseY = floorY - minY + 0.004;
    newDesks.push({ x, y: baseY, z, rx, ry, rz, floor });
    placedFootprints.push({ floor, x, z, radius: 0.64 });
    if (addCollider && colliders) {
      const col: AABBCollider = {
        id: `ab_desk_${newDesks.length}`,
        minX: x - 0.56,
        maxX: x + 0.56,
        minY: floorY,
        maxY: floorY + 0.85,
        minZ: z - 0.56,
        maxZ: z + 0.56,
        blocksSight: false,
        active: true,
        tag: 'prop',
      };
      colliders.push(col);
      collidersByFloor.get(floor)!.push(col);
    }
  };

  const addChair = (
    room: { floor: 1 | 2 | 3 },
    x: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    addCollider: boolean
  ) => {
    const floorY = (room.floor - 1) * FLOOR_HEIGHT;
    const minY = computeRotatedGeometryMinY(schoolChairGeo, rx, ry, rz);
    const baseY = floorY - minY + 0.004;
    newChairs.push({ x, y: baseY, z, rx, ry, rz });
    placedFootprints.push({ floor: room.floor, x, z, radius: 0.36 });
    if (addCollider && colliders) {
      const col: AABBCollider = {
        id: `ab_chair_${newChairs.length}`,
        minX: x - 0.28,
        maxX: x + 0.28,
        minY: floorY,
        maxY: floorY + 0.88,
        minZ: z - 0.28,
        maxZ: z + 0.28,
        blocksSight: false,
        active: true,
        tag: 'prop',
      };
      colliders.push(col);
      collidersByFloor.get(room.floor)!.push(col);
    }
  };

  for (const room of CLASSROOMS) {
    const floorY = (room.floor - 1) * FLOOR_HEIGHT;
    const roomW = room.maxX - room.minX;
    const roomD = room.maxZ - room.minZ;

    // Generate organic candidate desk slots across room interior
    const stepX = roomW > 18 ? 3.2 : 2.35;
    const stepZ = roomD > 18 ? 3.2 : 2.3;
    const candidates: Array<{ x: number; z: number }> = [];
    for (let x = room.minX + 1.85; x <= room.maxX - 1.85; x += stepX) {
      for (let z = room.minZ + 1.85; z <= room.maxZ - 1.85; z += stepZ) {
        candidates.push({
          x: x + (rng() - 0.5) * 0.45,
          z: z + (rng() - 0.5) * 0.45,
        });
      }
    }
    // Shuffle candidates deterministically so desk clusters feel natural, not mechanical grids
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = candidates[i];
      candidates[i] = candidates[j];
      candidates[j] = tmp;
    }

    let placedDesksInRoom = 0;
    for (let i = 0; i < candidates.length && placedDesksInRoom < room.extraDesks; i++) {
      const c = candidates[i];
      const isOverturned = rng() < 0.38;
      const skewed = rng() < 0.55;
      const dRy = room.deskRy + (skewed ? (rng() - 0.5) * 1.1 : (rng() - 0.5) * 0.22);
      if (!isSpotClear(room, c.x, c.z, 0.70, 1.15, true)) continue;

      if (isOverturned) {
        const tipX = rng() < 0.55;
        addDesk(
          room.floor,
          c.x,
          c.z,
          tipX ? (rng() < 0.5 ? 1.54 : -1.54) : 0,
          dRy,
          tipX ? 0 : (rng() < 0.5 ? 1.54 : -1.54),
          true
        );
      } else {
        addDesk(room.floor, c.x, c.z, 0, dRy, 0, false);
        allDeskTops.push({
          x: c.x,
          y: floorY,
          z: c.z,
          ry: dRy,
          topY: floorY + 0.768,
          halfW: 0.50,
          halfD: 0.28,
          hasBuiltInSeat: false,
        });

        const deskHalfX = Math.abs(Math.cos(dRy)) * 0.54 + Math.abs(Math.sin(dRy)) * 0.31;
        const deskHalfZ = Math.abs(Math.sin(dRy)) * 0.54 + Math.abs(Math.cos(dRy)) * 0.31;
        if (colliders) {
          const col: AABBCollider = {
            id: `ab_desk_${newDesks.length}`,
            minX: c.x - deskHalfX,
            maxX: c.x + deskHalfX,
            minY: floorY,
            maxY: floorY + 0.78,
            minZ: c.z - deskHalfZ,
            maxZ: c.z + deskHalfZ,
            blocksSight: false,
            active: true,
            tag: 'prop',
          };
          colliders.push(col);
          collidersByFloor.get(room.floor)!.push(col);
        }
      }

      // Pair with a natural or overturned chair near the desk
      const chRoll = rng();
      const sinD = Math.sin(dRy);
      const cosD = Math.cos(dRy);
      if (!isOverturned && chRoll < 0.35) {
        const pull = 0.58 + rng() * 0.14;
        const cx = c.x + sinD * pull + (rng() - 0.5) * 0.08;
        const cz = c.z + cosD * pull + (rng() - 0.5) * 0.08;
        if (isSpotClear(room, cx, cz, 0.28, 1.0, true)) {
          addChair(room, cx, cz, 0, dRy + Math.PI + (rng() - 0.5) * 0.3, 0, true);
        }
      } else if (!isOverturned && chRoll < 0.58) {
        const pull = 0.76 + rng() * 0.24;
        const cx = c.x + sinD * pull + (rng() - 0.5) * 0.24;
        const cz = c.z + cosD * pull + (rng() - 0.5) * 0.24;
        if (isSpotClear(room, cx, cz, 0.30, 1.0, true)) {
          const twist = (rng() < 0.5 ? 1 : -1) * (0.45 + rng() * 0.75);
          addChair(room, cx, cz, 0, dRy + Math.PI + twist, 0, true);
        }
      } else {
        const pull = 0.88 + rng() * 0.34;
        const cx = c.x + sinD * pull + (rng() - 0.5) * 0.34;
        const cz = c.z + cosD * pull + (rng() - 0.5) * 0.34;
        if (isSpotClear(room, cx, cz, 0.44, 1.02, true)) {
          const tipSide = rng() < 0.5;
          const rx = tipSide ? 1.54 : 0;
          const rz = tipSide ? 0 : (rng() < 0.5 ? 1.54 : -1.54);
          addChair(room, cx, cz, rx, rng() * Math.PI * 2, rz, false);
        }
      }

      placedDesksInRoom++;
    }

    // Add loose overturned or stray chairs near room corners / beside existing desk clusters
    let looseAdded = 0;
    for (let attempt = 0; attempt < 22 && looseAdded < room.extraLooseChairs + 1; attempt++) {
      const edgeBias = rng() < 0.65;
      const rxPos = edgeBias
        ? rng() < 0.5
          ? room.minX + 1.15 + rng() * 2.1
          : room.maxX - 1.15 - rng() * 2.1
        : room.minX + 1.5 + rng() * (roomW - 3.0);
      const rzPos = edgeBias
        ? rng() < 0.5
          ? room.minZ + 1.15 + rng() * 2.1
          : room.maxZ - 1.15 - rng() * 2.1
        : room.minZ + 1.5 + rng() * (roomD - 3.0);

      if (!isSpotClear(room, rxPos, rzPos, 0.46, 1.12, true)) continue;
      const overturned = rng() < 0.80;
      if (overturned) {
        const tipX = rng() < 0.5;
        addChair(
          room,
          rxPos,
          rzPos,
          tipX ? (rng() < 0.5 ? 1.55 : -1.55) : 0,
          rng() * Math.PI * 2,
          tipX ? 0 : (rng() < 0.5 ? 1.55 : -1.55),
          false
        );
      } else {
        addChair(room, rxPos, rzPos, 0, rng() * Math.PI * 2, 0, true);
      }
      looseAdded++;
    }
  }

  // Hallway & Corridor Overturned Desks + Knocked Chairs (tucked safely clear of nav centerlines, doors & lockers)
  for (const hall of HALLWAYS) {
    let hallFurnPlaced = 0;
    for (let attempt = 0; attempt < 28 && hallFurnPlaced < hall.maxHallFurniture; attempt++) {
      const alongX = (hall.maxX - hall.minX) >= (hall.maxZ - hall.minZ);
      const hx = alongX
        ? hall.minX + 0.9 + rng() * (hall.maxX - hall.minX - 1.8)
        : rng() < 0.5
          ? hall.minX + 0.52 + rng() * 0.45
          : hall.maxX - 0.52 - rng() * 0.45;
      const hz = !alongX
        ? hall.minZ + 0.9 + rng() * (hall.maxZ - hall.minZ - 1.8)
        : rng() < 0.5
          ? hall.minZ + 0.52 + rng() * 0.45
          : hall.maxZ - 0.52 - rng() * 0.45;

      const isDesk = rng() < 0.36;
      const rad = isDesk ? 0.68 : 0.46;
      if (!isSpotClear(hall, hx, hz, rad, 1.48, true)) continue;
      if (isDesk) {
        const tipX = rng() < 0.5;
        addDesk(
          hall.floor,
          hx,
          hz,
          tipX ? (rng() < 0.5 ? 1.54 : -1.54) : 0,
          rng() * Math.PI * 2,
          tipX ? 0 : (rng() < 0.5 ? 1.54 : -1.54),
          true
        );
      } else {
        const tipX = rng() < 0.5;
        addChair(
          hall,
          hx,
          hz,
          tipX ? (rng() < 0.5 ? 1.55 : -1.55) : 0,
          rng() * Math.PI * 2,
          tipX ? 0 : (rng() < 0.5 ? 1.55 : -1.55),
          false
        );
      }
      hallFurnPlaced++;
    }
  }

  if (newDesks.length > 0) {
    const soloTopInst = new THREE.InstancedMesh(soloDeskWoodGeo, mats.oakWood, newDesks.length);
    const soloFrameInst = new THREE.InstancedMesh(soloDeskFrameGeo, mats.darkSteel, newDesks.length);
    newDesks.forEach((d, idx) => {
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(d.rx, d.ry, d.rz);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      soloTopInst.setMatrixAt(idx, dummy.matrix);
      soloFrameInst.setMatrixAt(idx, dummy.matrix);
    });
    soloTopInst.instanceMatrix.needsUpdate = true;
    soloFrameInst.instanceMatrix.needsUpdate = true;
    soloTopInst.computeBoundingSphere();
    soloFrameInst.computeBoundingSphere();
    soloTopInst.castShadow = quality === 'high' && !isSoftwareGl;
    soloTopInst.receiveShadow = true;
    soloFrameInst.receiveShadow = true;
    highShadowCasters.push(soloTopInst);
    root.add(soloTopInst, soloFrameInst);
  }

  if (newChairs.length > 0) {
    const chairInst = new THREE.InstancedMesh(schoolChairGeo, mats.oakWood, newChairs.length);
    newChairs.forEach((ch, idx) => {
      dummy.position.set(ch.x, ch.y, ch.z);
      dummy.rotation.set(ch.rx, ch.ry, ch.rz);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chairInst.setMatrixAt(idx, dummy.matrix);
    });
    chairInst.instanceMatrix.needsUpdate = true;
    chairInst.computeBoundingSphere();
    chairInst.castShadow = quality === 'high' && !isSoftwareGl;
    chairInst.receiveShadow = true;
    highShadowCasters.push(chairInst);
    root.add(chairInst);
  }

  // ---------------------------------------------------------------------------
  // 2. DIRTY FLOOR GRIME DECALS, SCATTERED PAPERS, CRUMPLED WADS & NOTEBOOKS
  // ---------------------------------------------------------------------------
  const grimeGeo = track(new THREE.PlaneGeometry(1.95, 1.95));
  grimeGeo.rotateX(-Math.PI / 2);

  const paperGeo = track(new THREE.PlaneGeometry(0.26, 0.34));
  paperGeo.rotateX(-Math.PI / 2);

  const crumpledGeo = track(createCrumpledPaperGeometry());
  const garbageBagGeo = track(createGarbageBagGeometry());
  const crushedCanGeo = track(createCrushedCanGeometry());
  const trashCartonGeo = track(new THREE.BoxGeometry(0.26, 0.14, 0.20));

  const notebookCoverGeo = track(new THREE.BoxGeometry(0.24, 0.024, 0.31));
  const notebookPageGeo = track(new THREE.BoxGeometry(0.22, 0.018, 0.29));

  const grimeTransforms: Array<{ x: number; y: number; z: number; ry: number; sx: number; sz: number; tone: number }> = [];
  const flatPapers: Array<{ x: number; y: number; z: number; ry: number; sx: number; sz: number }> = [];
  const crumpledWads: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; sc: number }> = [];
  const garbageBags: Array<{ x: number; y: number; z: number; ry: number; sx: number; sy: number; sz: number }> = [];
  const crushedCans: Array<{ x: number; y: number; z: number; ry: number; sc: number; color: number }> = [];
  const trashCartons: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; sx: number; sy: number; sz: number; color: number }> = [];
  const notebookCovers: Array<{ x: number; y: number; z: number; ry: number; sc: number; tone: number }> = [];
  const notebookPages: Array<{ x: number; y: number; z: number; ry: number; sc: number }> = [];

  const canScatterFloor = (
    bounds: { floor: 1 | 2 | 3; minX: number; maxX: number; minZ: number; maxZ: number },
    x: number,
    z: number,
    margin = 0.38
  ): boolean => {
    if (!isInsideBounds(bounds, x, z, margin)) return false;
    for (let i = 0; i < keycards.length; i++) {
      const k = keycards[i];
      if (k.floor === bounds.floor && Math.hypot(x - k.x, z - k.z) < 1.35) return false;
    }
    return true;
  };

  const spawnTrashPileAt = (floor: 1 | 2 | 3, cx: number, cz: number, bagCount: number) => {
    const floorY = (floor - 1) * FLOOR_HEIGHT;
    grimeTransforms.push({
      x: cx,
      y: floorY + 0.0085,
      z: cz,
      ry: rng() * Math.PI * 2,
      sx: 0.9 + rng() * 0.75,
      sz: 0.9 + rng() * 0.75,
      tone: 0.34 + rng() * 0.28,
    });
    for (let b = 0; b < bagCount; b++) {
      const bx = cx + (rng() - 0.5) * 0.56;
      const bz = cz + (rng() - 0.5) * 0.56;
      if (!hasSolidFloorAt(floor, bx, bz)) continue;
      garbageBags.push({
        x: bx,
        y: floorY + 0.002,
        z: bz,
        ry: rng() * Math.PI * 2,
        sx: 0.78 + rng() * 0.45,
        sy: 0.72 + rng() * 0.42,
        sz: 0.78 + rng() * 0.45,
      });
    }
    const canPalette = [0x9e342d, 0x3b6e8c, 0x8d8f94, 0x627a46, 0xa87d32];
    const cartonPalette = [0x6e5942, 0x524637, 0x7c6950];
    const scrapCount = 3 + Math.floor(rng() * 4);
    for (let s = 0; s < scrapCount; s++) {
      const sx = cx + (rng() - 0.5) * 1.15;
      const sz = cz + (rng() - 0.5) * 1.15;
      if (!hasSolidFloorAt(floor, sx, sz)) continue;
      if (rng() < 0.68) {
        crushedCans.push({
          x: sx,
          y: floorY + 0.002,
          z: sz,
          ry: rng() * Math.PI * 2,
          sc: 0.85 + rng() * 0.42,
          color: canPalette[Math.floor(rng() * canPalette.length)],
        });
      } else {
        const sc = 0.72 + rng() * 0.55;
        trashCartons.push({
          x: sx,
          y: floorY + 0.055 * sc,
          z: sz,
          rx: (rng() - 0.5) * 0.18,
          ry: rng() * Math.PI * 2,
          rz: (rng() - 0.5) * 0.18,
          sx: sc,
          sy: sc * (0.62 + rng() * 0.35),
          sz: sc,
          color: cartonPalette[Math.floor(rng() * cartonPalette.length)],
        });
      }
    }
  };

  for (const room of CLASSROOMS) {
    const floorY = (room.floor - 1) * FLOOR_HEIGHT;
    const roomW = room.maxX - room.minX;
    const roomD = room.maxZ - room.minZ;

    // A) Heavy floor grime/dust/dirt patches inside classroom
    const extraGrime = room.grimeCount + 5;
    for (let g = 0; g < extraGrime; g++) {
      const gx = room.minX + 0.75 + rng() * (roomW - 1.5);
      const gz = room.minZ + 0.75 + rng() * (roomD - 1.5);
      if (!hasSolidFloorAt(room.floor, gx, gz)) continue;
      grimeTransforms.push({
        x: gx,
        y: floorY + 0.008 + (g % 4) * 0.0005,
        z: gz,
        ry: rng() * Math.PI * 2,
        sx: 0.82 + rng() * 1.15,
        sz: 0.82 + rng() * 1.15,
        tone: 0.36 + rng() * 0.34,
      });
    }

    // A2) Classroom garbage piles in corners / along wall edges
    const roomPileTarget = 2 + (roomW > 18 ? 2 : 0);
    let roomPiles = 0;
    for (let attempt = 0; attempt < 16 && roomPiles < roomPileTarget; attempt++) {
      const gx = rng() < 0.5 ? room.minX + 0.65 + rng() * 1.8 : room.maxX - 0.65 - rng() * 1.8;
      const gz = rng() < 0.5 ? room.minZ + 0.65 + rng() * 1.8 : room.maxZ - 0.65 - rng() * 1.8;
      if (!isSpotClear(room, gx, gz, 0.52, 1.15, true)) continue;
      spawnTrashPileAt(room.floor, gx, gz, 1 + (rng() < 0.55 ? 1 : 0));
      placedFootprints.push({ floor: room.floor, x: gx, z: gz, radius: 0.46 });
      roomPiles++;
    }

    // B) Dense scattered paper clusters, crumpled paper wads & dropped books
    const clusters = room.paperClusters + 4;
    for (let c = 0; c < clusters; c++) {
      const nearWall = rng() < 0.48;
      const cx = nearWall
        ? rng() < 0.5
          ? room.minX + 0.6 + rng() * 2.4
          : room.maxX - 0.6 - rng() * 2.4
        : room.minX + 0.85 + rng() * (roomW - 1.7);
      const cz = nearWall
        ? rng() < 0.5
          ? room.minZ + 0.6 + rng() * 2.4
          : room.maxZ - 0.6 - rng() * 2.4
        : room.minZ + 0.85 + rng() * (roomD - 1.7);

      const sheetsInCluster = 3 + Math.floor(rng() * 4);
      for (let s = 0; s < sheetsInCluster; s++) {
        const px = cx + (rng() - 0.5) * 1.25;
        const pz = cz + (rng() - 0.5) * 1.25;
        if (!canScatterFloor(room, px, pz)) continue;
        const isTornStrip = rng() < 0.28;
        flatPapers.push({
          x: px,
          y: floorY + 0.013 + ((flatPapers.length % 7) * 0.0005),
          z: pz,
          ry: rng() * Math.PI * 2,
          sx: isTornStrip ? 0.55 + rng() * 0.35 : 0.78 + rng() * 0.38,
          sz: isTornStrip ? 0.45 + rng() * 0.35 : 0.78 + rng() * 0.38,
        });
      }

      const wadCount = 1 + (rng() < 0.65 ? 1 : 0);
      for (let w = 0; w < wadCount; w++) {
        const wx = cx + (rng() - 0.5) * 1.35;
        const wz = cz + (rng() - 0.5) * 1.35;
        if (!canScatterFloor(room, wx, wz, 0.42)) continue;
        crumpledWads.push({
          x: wx,
          y: floorY + 0.003,
          z: wz,
          rx: 0,
          ry: rng() * Math.PI * 2,
          rz: 0,
          sc: 0.8 + rng() * 0.55,
        });
      }

      if (rng() < 0.52 && canScatterFloor(room, cx, cz, 0.48)) {
        const nbRy = rng() * Math.PI * 2;
        notebookCovers.push({
          x: cx,
          y: floorY + 0.014,
          z: cz,
          ry: nbRy,
          sc: 0.9 + rng() * 0.24,
          tone: rng(),
        });
        if (rng() < 0.58) {
          notebookPages.push({
            x: cx + Math.cos(nbRy) * 0.015,
            y: floorY + 0.019,
            z: cz - Math.sin(nbRy) * 0.015,
            ry: nbRy + 0.05,
            sc: 0.94,
          });
        }
      }
    }
  }

  // Hallway & Corridor Filth, Garbage Piles, Scattered Papers, Crumpled Wads & Books across all 3 floors
  for (const hall of HALLWAYS) {
    const floorY = (hall.floor - 1) * FLOOR_HEIGHT;
    const hW = hall.maxX - hall.minX;
    const hD = hall.maxZ - hall.minZ;

    // 1. Grime & dirt streaks across corridor floors
    for (let g = 0; g < hall.grimeCount; g++) {
      const gx = hall.minX + 0.6 + rng() * Math.max(0.4, hW - 1.2);
      const gz = hall.minZ + 0.6 + rng() * Math.max(0.4, hD - 1.2);
      if (!hasSolidFloorAt(hall.floor, gx, gz)) continue;
      grimeTransforms.push({
        x: gx,
        y: floorY + 0.0082 + (g % 4) * 0.0005,
        z: gz,
        ry: rng() * Math.PI * 2,
        sx: 0.85 + rng() * 1.15,
        sz: 0.85 + rng() * 1.15,
        tone: 0.34 + rng() * 0.32,
      });
    }

    // 2. Hallway garbage piles tucked safely along corridor wall edges
    let hallPiles = 0;
    for (let attempt = 0; attempt < 24 && hallPiles < hall.garbagePiles; attempt++) {
      const alongX = hW >= hD;
      const gx = alongX
        ? hall.minX + 0.8 + rng() * Math.max(0.4, hW - 1.6)
        : rng() < 0.5
          ? hall.minX + 0.45 + rng() * 0.45
          : hall.maxX - 0.45 - rng() * 0.45;
      const gz = !alongX
        ? hall.minZ + 0.8 + rng() * Math.max(0.4, hD - 1.6)
        : rng() < 0.5
          ? hall.minZ + 0.45 + rng() * 0.45
          : hall.maxZ - 0.45 - rng() * 0.45;
      if (!isSpotClear(hall, gx, gz, 0.45, 1.38, true)) continue;
      spawnTrashPileAt(hall.floor, gx, gz, 1 + (rng() < 0.5 ? 1 : 0));
      placedFootprints.push({ floor: hall.floor, x: gx, z: gz, radius: 0.42 });
      hallPiles++;
    }

    // 3. Scattered flat papers, crumpled wads & dropped books in corridors
    for (let c = 0; c < hall.paperClusters; c++) {
      const cx = hall.minX + 0.55 + rng() * Math.max(0.4, hW - 1.1);
      const cz = hall.minZ + 0.55 + rng() * Math.max(0.4, hD - 1.1);
      if (!canScatterFloor(hall, cx, cz, 0.35)) continue;

      const sheetCount = 2 + Math.floor(rng() * 3);
      for (let s = 0; s < sheetCount; s++) {
        const px = cx + (rng() - 0.5) * 1.1;
        const pz = cz + (rng() - 0.5) * 1.1;
        if (!canScatterFloor(hall, px, pz, 0.3)) continue;
        flatPapers.push({
          x: px,
          y: floorY + 0.013 + ((flatPapers.length % 7) * 0.0005),
          z: pz,
          ry: rng() * Math.PI * 2,
          sx: 0.72 + rng() * 0.38,
          sz: 0.72 + rng() * 0.38,
        });
      }

      if (rng() < 0.78) {
        crumpledWads.push({
          x: cx + (rng() - 0.5) * 0.9,
          y: floorY + 0.003,
          z: cz + (rng() - 0.5) * 0.9,
          rx: 0,
          ry: rng() * Math.PI * 2,
          rz: 0,
          sc: 0.8 + rng() * 0.55,
        });
      }

      if (rng() < 0.42) {
        const nbRy = rng() * Math.PI * 2;
        notebookCovers.push({
          x: cx,
          y: floorY + 0.014,
          z: cz,
          ry: nbRy,
          sc: 0.92 + rng() * 0.22,
          tone: rng(),
        });
      }
    }
  }

  // C) Desktop Clutter: Notebooks & scattered sheets flush on classroom desk tops
  for (const desk of allDeskTops) {
    // Only decorate desks inside classroom/office zones (keep cafeteria/auditorium cleanly light)
    const floor: 1 | 2 | 3 = desk.y >= 8.5 ? 3 : desk.y >= 3.8 ? 2 : 1;
    const inClassroom = CLASSROOMS.some(
      (r) =>
        r.floor === floor &&
        desk.x >= r.minX &&
        desk.x <= r.maxX &&
        desk.z >= r.minZ &&
        desk.z <= r.maxZ
    );
    if (!inClassroom) continue;

    const cosR = Math.cos(desk.ry);
    const sinR = Math.sin(desk.ry);
    const toDeskWorld = (lx: number, lz: number): [number, number] => [
      desk.x + lx * cosR + lz * sinR,
      desk.z - lx * sinR + lz * cosR,
    ];

    if (rng() < 0.66) {
      const lx = (rng() - 0.5) * desk.halfW * 0.85;
      const lz = (rng() - 0.5) * desk.halfD * 0.65;
      const [nx, nz] = toDeskWorld(lx, lz);
      const nbRy = desk.ry + (rng() - 0.5) * 0.75;
      notebookCovers.push({
        x: nx,
        y: desk.topY + 0.012,
        z: nz,
        ry: nbRy,
        sc: 0.9 + rng() * 0.16,
        tone: rng(),
      });
      if (rng() < 0.6) {
        notebookPages.push({
          x: nx + Math.cos(nbRy) * 0.012,
          y: desk.topY + 0.022,
          z: nz - Math.sin(nbRy) * 0.012,
          ry: nbRy + (rng() - 0.5) * 0.12,
          sc: 0.95,
        });
      }
    }

    if (rng() < 0.74) {
      const sheetCount = rng() < 0.45 ? 2 : 1;
      for (let s = 0; s < sheetCount; s++) {
        const lx = (rng() - 0.5) * desk.halfW * 1.05;
        const lz = (rng() - 0.5) * desk.halfD * 0.8;
        const [px, pz] = toDeskWorld(lx, lz);
        flatPapers.push({
          x: px,
          y: desk.topY + 0.004 + s * 0.0025,
          z: pz,
          ry: desk.ry + (rng() - 0.5) * 0.9,
          sx: 0.76 + rng() * 0.24,
          sz: 0.76 + rng() * 0.24,
        });
      }
    }
  }

  if (grimeTransforms.length > 0) {
    const grimeInst = new THREE.InstancedMesh(grimeGeo, mats.floorGrimeDecal, grimeTransforms.length);
    const col = new THREE.Color();
    grimeTransforms.forEach((g, idx) => {
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(0, g.ry, 0);
      dummy.scale.set(g.sx, 1, g.sz);
      dummy.updateMatrix();
      grimeInst.setMatrixAt(idx, dummy.matrix);
      col.setRGB(g.tone, g.tone * 0.96, g.tone * 0.9);
      grimeInst.setColorAt(idx, col);
    });
    grimeInst.instanceMatrix.needsUpdate = true;
    if (grimeInst.instanceColor) grimeInst.instanceColor.needsUpdate = true;
    grimeInst.computeBoundingSphere();
    grimeInst.receiveShadow = true;
    root.add(grimeInst);
  }

  if (flatPapers.length > 0) {
    const paperInst = new THREE.InstancedMesh(paperGeo, mats.debrisPaper, flatPapers.length);
    const col = new THREE.Color();
    flatPapers.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.ry, 0);
      dummy.scale.set(p.sx, 1, p.sz);
      dummy.updateMatrix();
      paperInst.setMatrixAt(idx, dummy.matrix);
      const shade = 0.78 + ((idx * 37) % 22) * 0.01;
      col.setRGB(shade, shade * 0.97, shade * 0.9);
      paperInst.setColorAt(idx, col);
    });
    paperInst.instanceMatrix.needsUpdate = true;
    if (paperInst.instanceColor) paperInst.instanceColor.needsUpdate = true;
    paperInst.computeBoundingSphere();
    paperInst.receiveShadow = true;
    root.add(paperInst);
  }

  if (crumpledWads.length > 0) {
    const wadInst = new THREE.InstancedMesh(crumpledGeo, mats.debrisPaper, crumpledWads.length);
    crumpledWads.forEach((w, idx) => {
      dummy.position.set(w.x, w.y, w.z);
      dummy.rotation.set(w.rx, w.ry, w.rz);
      dummy.scale.setScalar(w.sc);
      dummy.updateMatrix();
      wadInst.setMatrixAt(idx, dummy.matrix);
    });
    wadInst.instanceMatrix.needsUpdate = true;
    wadInst.computeBoundingSphere();
    wadInst.receiveShadow = true;
    root.add(wadInst);
  }

  if (notebookCovers.length > 0) {
    const nbInst = new THREE.InstancedMesh(notebookCoverGeo, mats.notebookCover, notebookCovers.length);
    const col = new THREE.Color();
    notebookCovers.forEach((nb, idx) => {
      dummy.position.set(nb.x, nb.y, nb.z);
      dummy.rotation.set(0, nb.ry, 0);
      dummy.scale.setScalar(nb.sc);
      dummy.updateMatrix();
      nbInst.setMatrixAt(idx, dummy.matrix);
      if (nb.tone < 0.34) col.setHex(0x6c4c4a);
      else if (nb.tone < 0.68) col.setHex(0x4c5a6c);
      else col.setHex(0x5a6252);
      nbInst.setColorAt(idx, col);
    });
    nbInst.instanceMatrix.needsUpdate = true;
    if (nbInst.instanceColor) nbInst.instanceColor.needsUpdate = true;
    nbInst.computeBoundingSphere();
    nbInst.receiveShadow = true;
    root.add(nbInst);
  }

  if (notebookPages.length > 0) {
    const nbPageInst = new THREE.InstancedMesh(notebookPageGeo, mats.debrisPaper, notebookPages.length);
    notebookPages.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.ry, 0);
      dummy.scale.setScalar(p.sc);
      dummy.updateMatrix();
      nbPageInst.setMatrixAt(idx, dummy.matrix);
    });
    nbPageInst.instanceMatrix.needsUpdate = true;
    nbPageInst.computeBoundingSphere();
    nbPageInst.receiveShadow = true;
    root.add(nbPageInst);
  }

  if (garbageBags.length > 0) {
    const bagInst = new THREE.InstancedMesh(garbageBagGeo, mats.garbageBag, garbageBags.length);
    garbageBags.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.ry, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      bagInst.setMatrixAt(idx, dummy.matrix);
    });
    bagInst.instanceMatrix.needsUpdate = true;
    bagInst.computeBoundingSphere();
    bagInst.castShadow = quality === 'high' && !isSoftwareGl;
    bagInst.receiveShadow = true;
    highShadowCasters.push(bagInst);
    root.add(bagInst);
  }

  if (crushedCans.length > 0) {
    const canInst = new THREE.InstancedMesh(crushedCanGeo, mats.trashScrap, crushedCans.length);
    const col = new THREE.Color();
    crushedCans.forEach((c, idx) => {
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.ry, 0);
      dummy.scale.setScalar(c.sc);
      dummy.updateMatrix();
      canInst.setMatrixAt(idx, dummy.matrix);
      col.setHex(c.color);
      canInst.setColorAt(idx, col);
    });
    canInst.instanceMatrix.needsUpdate = true;
    if (canInst.instanceColor) canInst.instanceColor.needsUpdate = true;
    canInst.computeBoundingSphere();
    canInst.receiveShadow = true;
    root.add(canInst);
  }

  if (trashCartons.length > 0) {
    const cartonInst = new THREE.InstancedMesh(trashCartonGeo, mats.trashScrap, trashCartons.length);
    const col = new THREE.Color();
    trashCartons.forEach((tc, idx) => {
      dummy.position.set(tc.x, tc.y, tc.z);
      dummy.rotation.set(tc.rx, tc.ry, tc.rz);
      dummy.scale.set(tc.sx, tc.sy, tc.sz);
      dummy.updateMatrix();
      cartonInst.setMatrixAt(idx, dummy.matrix);
      col.setHex(tc.color);
      cartonInst.setColorAt(idx, col);
    });
    cartonInst.instanceMatrix.needsUpdate = true;
    if (cartonInst.instanceColor) cartonInst.instanceColor.needsUpdate = true;
    cartonInst.computeBoundingSphere();
    cartonInst.receiveShadow = true;
    root.add(cartonInst);
  }

  // ---------------------------------------------------------------------------
  // 3. DUSTY COBWEBS IN CLASSROOM CORNERS & UNDER/AROUND FURNITURE
  // ---------------------------------------------------------------------------
  const cobwebGeo = track(new THREE.PlaneGeometry(1.18, 1.12));
  const cobwebs: Array<{ x: number; y: number; z: number; rx: number; ry: number; sc: number }> = [];

  for (const room of CLASSROOMS) {
    const floorY = (room.floor - 1) * FLOOR_HEIGHT;
    const innerMinX = room.minX + 0.18;
    const innerMaxX = room.maxX - 0.18;
    const innerMinZ = room.minZ + 0.18;
    const innerMaxZ = room.maxZ - 0.18;

    const corners: Array<[number, number, number, number]> = [
      [innerMinX, innerMinZ, 1, 1],
      [innerMaxX, innerMinZ, -1, 1],
      [innerMinX, innerMaxZ, 1, -1],
      [innerMaxX, innerMaxZ, -1, -1],
    ];

    for (const [cx, cz, inX, inZ] of corners) {
      // Upper ceiling-wall corner cobweb (4.6m clear ceiling height)
      if (rng() < 0.85) {
        const sc = 0.9 + rng() * 0.42;
        const inset = 0.41 * sc;
        cobwebs.push({
          x: cx + inX * inset,
          y: floorY + 4.56 - 0.54 * sc,
          z: cz + inZ * inset,
          rx: 0.24,
          ry: Math.atan2(inX, inZ),
          sc,
        });
      }
      // Lower neglected corner cobweb near baseboards (on medium/high or 50% on low)
      if ((quality !== 'low' || rng() < 0.5) && rng() < 0.58) {
        const sc = 0.55 + rng() * 0.26;
        const inset = 0.36 * sc;
        cobwebs.push({
          x: cx + inX * inset,
          y: floorY + 0.56 * sc,
          z: cz + inZ * inset,
          rx: 0.18,
          ry: Math.atan2(inX, inZ),
          sc,
        });
      }
    }
  }

  if (cobwebs.length > 0) {
    const cobwebInst = new THREE.InstancedMesh(cobwebGeo, mats.cobweb, cobwebs.length);
    cobwebs.forEach((cw, idx) => {
      dummy.position.set(cw.x, cw.y, cw.z);
      dummy.rotation.set(cw.rx, cw.ry, 0, 'YXZ');
      dummy.scale.setScalar(cw.sc);
      dummy.updateMatrix();
      cobwebInst.setMatrixAt(idx, dummy.matrix);
    });
    cobwebInst.instanceMatrix.needsUpdate = true;
    cobwebInst.computeBoundingSphere();
    root.add(cobwebInst);
  }
}
