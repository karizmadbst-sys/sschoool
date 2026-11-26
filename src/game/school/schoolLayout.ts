import * as THREE from 'three';
import {
  AABBCollider,
  FLOOR_HEIGHT,
  NavNode,
  StairRamp,
} from '../types';

export interface WallSegmentSpec {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  floor: 1 | 2 | 3;
  height?: number;
  thickness?: number;
  hasDoorway?: boolean;
  doorWidth?: number;
  hasWindow?: boolean;
  isExitWall?: boolean;
}

export interface FloorSlabSpec {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  thickness?: number;
  material: 'terrazzo' | 'gym' | 'courtyard' | 'concrete' | 'lab';
}

export interface DoorSpawnSpec {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  width: number;
  startsOpen?: boolean;
  isExitDoor?: boolean;
}

export interface LockerSpawnSpec {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  /** Facing angle of locker front (radians around Y) */
  rotY: number;
}

export interface KeycardSpawnSpec {
  id: string;
  label: string;
  floor: 1 | 2 | 3;
  zone: string;
  x: number;
  y: number;
  z: number;
}

export interface RoomZone {
  floor: 1 | 2 | 3;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SchoolBlueprint {
  slabs: FloorSlabSpec[];
  walls: WallSegmentSpec[];
  stairs: StairRamp[];
  doors: DoorSpawnSpec[];
  lockers: LockerSpawnSpec[];
  keycards: KeycardSpawnSpec[];
  navNodes: Map<string, NavNode>;
  zones: RoomZone[];
  colliders: AABBCollider[];
}

export function buildSchoolBlueprint(): SchoolBlueprint {
  const slabs: FloorSlabSpec[] = [];
  const walls: WallSegmentSpec[] = [];
  const stairs: StairRamp[] = [];
  const doors: DoorSpawnSpec[] = [];
  const lockers: LockerSpawnSpec[] = [];
  const colliders: AABBCollider[] = [];

  // ---------------------------------------------------------------------------
  // 1. MASSIVE 3-STORY SCHOOL SLABS & CEILINGS (140m x 100m, X:-70..70, Z:-50..50)
  // ---------------------------------------------------------------------------
  // Floor 1 (y = 0)
  slabs.push({ minX: -70, maxX: 70, minZ: -50, maxZ: 50, y: 0, thickness: 0.4, material: 'terrazzo' });
  // Gym Hardwood Overlay on Floor 1 North-West Core
  slabs.push({ minX: -49.6, maxX: -21.2, minZ: -49.6, maxZ: -20.8, y: 0.02, thickness: 0.04, material: 'gym' });
  // Indoor Courtyard Stone Pavers (North Center)
  slabs.push({ minX: -14.8, maxX: 14.8, minZ: -49.6, maxZ: -20.8, y: 0.02, thickness: 0.04, material: 'courtyard' });
  // Science Lab & Storage Tile Overlays on Floor 1 Outer Kitchen
  slabs.push({ minX: 50.2, maxX: 69.6, minZ: -49.6, maxZ: -20.8, y: 0.02, thickness: 0.04, material: 'lab' });

  // Upper Floors (y = 5.0 & y = 10.0) — Clean cutouts for:
  //   - Central Atrium Void: X[-9..9], Z[-8.5..8.5]
  //   - Gym Double-Height Void: X[-50..-21], Z[-50..-20.5]
  //   - Indoor Courtyard Open Sky: X[-15..15], Z[-50..-20.5]
  //   - West & East Stairwell Shafts: X[-50..-41] & X[41..50], Z[-14.5..14.5]
  //   - Passenger Elevator Shaft: X[-26.8..-23.2], Z[10.6..14.2]
  const addUpperFloor = (y: number, includeGymFloor: boolean) => {
    // South Wing & South Main Corridor (Z: 14.5 .. 50)
    slabs.push({ minX: -70, maxX: 70, minZ: 14.5, maxZ: 50, y, thickness: 0.4, material: 'terrazzo' });
    // North Main Corridor & Inner Bridges (Z: -20.5 .. -8.5)
    slabs.push({ minX: -70, maxX: -9, minZ: -20.5, maxZ: -8.5, y, thickness: 0.4, material: 'terrazzo' });
    slabs.push({ minX: -9, maxX: 9, minZ: -20.5, maxZ: -8.5, y, thickness: 0.4, material: 'terrazzo' });
    slabs.push({ minX: 9, maxX: 70, minZ: -20.5, maxZ: -8.5, y, thickness: 0.4, material: 'terrazzo' });

    // Middle South Band (Z: 8.5 .. 14.5) split cleanly around Elevator Shaft X[-26.8..-23.2], Z[10.6..14.2]
    slabs.push({ minX: -41, maxX: -26.8, minZ: 8.5, maxZ: 14.5, y, thickness: 0.4, material: 'terrazzo' });
    slabs.push({ minX: -26.8, maxX: -23.2, minZ: 8.5, maxZ: 10.6, y, thickness: 0.4, material: 'terrazzo' });
    slabs.push({ minX: -26.8, maxX: -23.2, minZ: 14.2, maxZ: 14.5, y, thickness: 0.4, material: 'terrazzo' });
    slabs.push({ minX: -23.2, maxX: 41, minZ: 8.5, maxZ: 14.5, y, thickness: 0.4, material: 'terrazzo' });

    // Atrium West & East Balconies + Lounges (Z: -8.5 .. 8.5)
    slabs.push({ minX: -41, maxX: -9, minZ: -8.5, maxZ: 8.5, y, thickness: 0.4, material: 'terrazzo' });
    slabs.push({ minX: 9, maxX: 41, minZ: -8.5, maxZ: 8.5, y, thickness: 0.4, material: 'terrazzo' });

    // Far West & Far East Outer Middle Wings (Z: -8.5 .. 14.5)
    slabs.push({ minX: -70, maxX: -50, minZ: -8.5, maxZ: 14.5, y, thickness: 0.4, material: 'terrazzo' });
    slabs.push({ minX: 50, maxX: 70, minZ: -8.5, maxZ: 14.5, y, thickness: 0.4, material: 'terrazzo' });

    // North-East Wing (Library / Archive / Annexes: X: 15 .. 70, Z: -50 .. -20.5)
    slabs.push({ minX: 15, maxX: 70, minZ: -50, maxZ: -20.5, y, thickness: 0.4, material: 'terrazzo' });

    // North-West Wing (F3 has full floor over Gym; F2 has East viewing gallery + Outer West Storage room)
    if (includeGymFloor) {
      slabs.push({ minX: -70, maxX: -15, minZ: -50, maxZ: -20.5, y, thickness: 0.4, material: 'lab' });
    } else {
      slabs.push({ minX: -70, maxX: -50, minZ: -50, maxZ: -20.5, y, thickness: 0.4, material: 'terrazzo' });
      slabs.push({ minX: -21, maxX: -15, minZ: -50, maxZ: -20.5, y, thickness: 0.4, material: 'terrazzo' });
    }

    // West & East Stairwell Landings (Z: 11.2..14.5 South, Z: -8.5..-1.5 North)
    slabs.push({ minX: -50, maxX: -41, minZ: 11.2, maxZ: 14.5, y, thickness: 0.4, material: 'concrete' });
    slabs.push({ minX: -50, maxX: -41, minZ: -8.5, maxZ: -1.5, y, thickness: 0.4, material: 'concrete' });
    slabs.push({ minX: 41, maxX: 50, minZ: 11.2, maxZ: 14.5, y, thickness: 0.4, material: 'concrete' });
    slabs.push({ minX: 41, maxX: 50, minZ: -8.5, maxZ: -1.5, y, thickness: 0.4, material: 'concrete' });
  };

  addUpperFloor(5.0, false); // Floor 2
  addUpperFloor(10.0, true); // Floor 3

  // Roof Slab at y = 15.0 (leaving Atrium Skylight X[-9..9], Z[-8.5..8.5] & Courtyard X[-15..15], Z[-50..-20.5] open)
  slabs.push({ minX: -70, maxX: 70, minZ: 8.5, maxZ: 50, y: 15.0, thickness: 0.4, material: 'concrete' });
  slabs.push({ minX: -70, maxX: -15, minZ: -50, maxZ: 8.5, y: 15.0, thickness: 0.4, material: 'concrete' });
  slabs.push({ minX: 15, maxX: 70, minZ: -50, maxZ: 8.5, y: 15.0, thickness: 0.4, material: 'concrete' });
  slabs.push({ minX: -15, maxX: 15, minZ: -20.5, maxZ: -8.5, y: 15.0, thickness: 0.4, material: 'concrete' });
  slabs.push({ minX: -15, maxX: -9, minZ: -8.5, maxZ: 8.5, y: 15.0, thickness: 0.4, material: 'concrete' });
  slabs.push({ minX: 9, maxX: 15, minZ: -8.5, maxZ: 8.5, y: 15.0, thickness: 0.4, material: 'concrete' });

  // ---------------------------------------------------------------------------
  // 2. STAIRCASE RAMPS (3 Full 3-Story Stairwells)
  // ---------------------------------------------------------------------------
  stairs.push({
    id: 'stair_atrium_1_2',
    minX: -2.6,
    maxX: 2.6,
    minZ: -8.5,
    maxZ: 2.5,
    axis: 'z-',
    bottomY: 0,
    topY: 5.0,
  });
  stairs.push({
    id: 'stair_atrium_2_3',
    minX: 4.2,
    maxX: 8.4,
    minZ: -8.5,
    maxZ: 8.5,
    axis: 'z-',
    bottomY: 5.0,
    topY: 10.0,
  });
  stairs.push({
    id: 'stair_west_1_2',
    minX: -48.6,
    maxX: -45.0,
    minZ: -1.5,
    maxZ: 11.2,
    axis: 'z-',
    bottomY: 0,
    topY: 5.0,
  });
  stairs.push({
    id: 'stair_west_2_3',
    minX: -44.8,
    maxX: -41.4,
    minZ: -1.5,
    maxZ: 11.2,
    axis: 'z+',
    bottomY: 5.0,
    topY: 10.0,
  });
  stairs.push({
    id: 'stair_east_1_2',
    minX: 45.0,
    maxX: 48.6,
    minZ: -1.5,
    maxZ: 11.2,
    axis: 'z-',
    bottomY: 0,
    topY: 5.0,
  });
  stairs.push({
    id: 'stair_east_2_3',
    minX: 41.4,
    maxX: 44.8,
    minZ: -1.5,
    maxZ: 11.2,
    axis: 'z+',
    bottomY: 5.0,
    topY: 10.0,
  });

  // ---------------------------------------------------------------------------
  // 3. WALLS & DOORWAYS ACROSS ALL 3 FLOORS
  // ---------------------------------------------------------------------------
  const addExteriorPerimeter = (floor: 1 | 2 | 3) => {
    walls.push({ x1: -70, z1: -50, x2: 70, z2: -50, floor, hasWindow: true });
    walls.push({ x1: -70, z1: -50, x2: -70, z2: 50, floor, hasWindow: true });
    walls.push({ x1: 70, z1: -50, x2: 70, z2: 50, floor, hasWindow: true });
    if (floor === 1) {
      walls.push({
        x1: -70,
        z1: 50,
        x2: 70,
        z2: 50,
        floor,
        hasDoorway: true,
        doorWidth: 3.6,
        isExitWall: true,
      });
    } else {
      walls.push({ x1: -70, z1: 50, x2: 70, z2: 50, floor, hasWindow: true });
    }
  };

  const addDoor = (
    id: string,
    label: string,
    x: number,
    floor: 1 | 2 | 3,
    z: number,
    rotY: number,
    width = 2.4,
    startsOpen = false,
    isExitDoor = false
  ) => {
    doors.push({
      id,
      label,
      x,
      y: (floor - 1) * FLOOR_HEIGHT,
      z,
      rotY,
      width,
      startsOpen,
      isExitDoor,
    });
  };

  for (const floor of [1, 2, 3] as const) {
    addExteriorPerimeter(floor);

    // Indoor Courtyard Perimeter Walls (X[-15..15], Z[-50..-20.5])
    walls.push({
      x1: -15,
      z1: -20.5,
      x2: 15,
      z2: -20.5,
      floor,
      hasDoorway: floor === 1,
      doorWidth: 3.2,
      hasWindow: floor > 1,
    });
    walls.push({ x1: -15, z1: -50, x2: -15, z2: -20.5, floor, hasWindow: true });
    walls.push({ x1: 15, z1: -50, x2: 15, z2: -20.5, floor, hasWindow: true });

    // --- SOUTH WING CORRIDOR WALLS (Z = 20.5) ---
    // Far South-West Storage Room (X: -70 .. -50)
    walls.push({ x1: -70, z1: 20.5, x2: -50, z2: 20.5, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(
      `door_fsw_f${floor}`,
      floor === 1 ? 'Maintenance Storage Door' : floor === 2 ? 'Specimen Storage Door' : 'Hazmat Supply Door',
      -60,
      floor,
      20.5,
      0,
      2.6
    );

    // Core South-West Wing (X: -50 .. -21): Locker Hall F1 / Bio Lab F2 / Chem Lab 301 F3
    walls.push({ x1: -50, z1: 20.5, x2: -21, z2: 20.5, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(
      `door_ws_f${floor}`,
      floor === 1 ? 'Locker Hall Door' : floor === 2 ? 'Biology Lab Door' : 'Chemistry Lab Door',
      -35.5,
      floor,
      20.5,
      0,
      2.6
    );

    // Center-South Wing (X: -15 .. 15): Reception/Admin F1, Classrooms 201-202 F2, Art & Tech F3
    walls.push({ x1: -15, z1: 20.5, x2: 0, z2: 20.5, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(`door_cs_w_f${floor}`, floor === 1 ? 'Reception Door' : floor === 2 ? 'Room 201 Door' : 'Art Studio Door', -7.5, floor, 20.5, 0, 2.6, floor === 1);

    walls.push({ x1: 0, z1: 20.5, x2: 15, z2: 20.5, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(`door_cs_e_f${floor}`, floor === 1 ? 'Admin Office Door' : floor === 2 ? 'Room 202 Door' : 'Computer Lab Door', 7.5, floor, 20.5, 0, 2.6);

    if (floor === 1) {
      // Partial Reception/Admin partition leaving South Main Exit Foyer (Z: 34.5..50) spacious
      walls.push({ x1: 0, z1: 20.5, x2: 0, z2: 34.5, floor: 1, hasDoorway: true, doorWidth: 2.4 });
      addDoor('door_rec_adm_f1', 'Reception-Admin Pass', 0, 1, 27.5, Math.PI / 2, 2.4);
    } else {
      walls.push({ x1: 0, z1: 20.5, x2: 0, z2: 50, floor });
    }

    // Inter-Wing South Annex Corridors (X: -21..-15 and X: 15..21, Z: 20.5..50)
    walls.push({ x1: -21, z1: 20.5, x2: -15, z2: 20.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_sw_alcove_f${floor}`, 'West Annex Hall Door', -18, floor, 20.5, 0, 2.8, floor === 1);
    walls.push({ x1: 15, z1: 20.5, x2: 21, z2: 20.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_se_alcove_f${floor}`, 'East Annex Hall Door', 18, floor, 20.5, 0, 2.8);

    walls.push({ x1: -15, z1: 20.5, x2: -15, z2: 50, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(`door_rec_w_f${floor}`, floor === 1 ? 'Reception West Pass' : floor === 2 ? 'Room 201 West Pass' : 'Art Studio West Pass', -15, floor, 35.25, Math.PI / 2, 2.6);
    walls.push({ x1: 15, z1: 20.5, x2: 15, z2: 50, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(`door_adm_e_f${floor}`, floor === 1 ? 'Admin East Pass' : floor === 2 ? 'Room 202 East Pass' : 'Tech Lab East Pass', 15, floor, 35.25, Math.PI / 2, 2.6);

    // Core South-East Wing (X: 21 .. 50): Auditorium F1 / Subdivided Study & Lecture Rooms on F2-F3
    walls.push({ x1: 21, z1: 20.5, x2: 50, z2: 20.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_es_f${floor}`, floor === 1 ? 'Auditorium Door' : floor === 2 ? 'Study Wing Door' : 'Lecture Wing Door', 35.5, floor, 20.5, 0, 2.8);

    if (floor > 1) {
      // Inner T-corridor & 4 classrooms inside 2F Study Wing & 3F Lecture Wing (clear of X<=30 & X>=40 desks)
      walls.push({ x1: 32.8, z1: 20.5, x2: 32.8, z2: 33.0, floor, hasDoorway: true, doorWidth: 2.4 });
      addDoor(`door_se_nw_f${floor}`, floor === 2 ? 'Classroom 205 Door' : 'Classroom 308 Door', 32.8, floor, 26.75, Math.PI / 2, 2.4);
      walls.push({ x1: 38.2, z1: 20.5, x2: 38.2, z2: 33.0, floor, hasDoorway: true, doorWidth: 2.4 });
      addDoor(`door_se_ne_f${floor}`, floor === 2 ? 'Classroom 206 Door' : 'Classroom 309 Door', 38.2, floor, 26.75, Math.PI / 2, 2.4);
      walls.push({ x1: 21, z1: 33.0, x2: 32.8, z2: 33.0, floor });
      walls.push({ x1: 38.2, z1: 33.0, x2: 50, z2: 33.0, floor });
      walls.push({ x1: 21, z1: 37.5, x2: 35.5, z2: 37.5, floor, hasDoorway: true, doorWidth: 2.4 });
      addDoor(`door_se_sw_f${floor}`, floor === 2 ? 'Seminar 2A Door' : 'Lecture 304A Door', 28.25, floor, 37.5, 0, 2.4);
      walls.push({ x1: 35.5, z1: 37.5, x2: 50, z2: 37.5, floor, hasDoorway: true, doorWidth: 2.4 });
      addDoor(`door_se_se_f${floor}`, floor === 2 ? 'Seminar 2B Door' : 'Lecture 304B Door', 42.75, floor, 37.5, 0, 2.4);
      walls.push({ x1: 35.5, z1: 37.5, x2: 35.5, z2: 50, floor, hasDoorway: true, doorWidth: 2.4 });
      addDoor(`door_se_div_f${floor}`, 'Classroom Connecting Door', 35.5, floor, 43.75, Math.PI / 2, 2.4);
    }

    // Far South-East Room (X: 50 .. 70) -> T-corridor & 4 interconnected storage/office rooms on all 3 floors
    walls.push({ x1: 50, z1: 20.5, x2: 70, z2: 20.5, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(
      `door_fse_f${floor}`,
      floor === 1 ? 'East Storage Hall Door' : floor === 2 ? 'Lounge Hall Door' : 'Utility Wing Door',
      60,
      floor,
      20.5,
      0,
      2.6
    );
    walls.push({ x1: 57.5, z1: 20.5, x2: 57.5, z2: 33.0, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fse_nw_f${floor}`, floor === 1 ? 'Costume Closet' : floor === 2 ? 'Staff Room A' : 'Electrical Closet', 57.5, floor, 26.75, Math.PI / 2, 2.2);
    walls.push({ x1: 62.5, z1: 20.5, x2: 62.5, z2: 33.0, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fse_ne_f${floor}`, floor === 1 ? 'Stage Rigging' : floor === 2 ? 'Staff Room B' : 'HVAC Annex', 62.5, floor, 26.75, Math.PI / 2, 2.2);
    walls.push({ x1: 50, z1: 33.0, x2: 57.5, z2: 33.0, floor });
    walls.push({ x1: 62.5, z1: 33.0, x2: 70, z2: 33.0, floor });
    walls.push({ x1: 50, z1: 37.5, x2: 60, z2: 37.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fse_sw_f${floor}`, floor === 1 ? 'Prop Workshop' : floor === 2 ? 'Faculty Lounge' : 'Utility Bay A', 55.0, floor, 37.5, 0, 2.2);
    walls.push({ x1: 60, z1: 37.5, x2: 70, z2: 37.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fse_se_f${floor}`, floor === 1 ? 'Backstage Crate Room' : floor === 2 ? 'Copy Room' : 'Utility Bay B', 65.0, floor, 37.5, 0, 2.2);
    walls.push({ x1: 60, z1: 37.5, x2: 60, z2: 50, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fse_div_f${floor}`, 'South Utility Pass', 60, floor, 43.75, Math.PI / 2, 2.2);

    // Far South-West Room (X: -70 .. -50) -> T-corridor & 4 interconnected storage/office rooms on all 3 floors
    walls.push({ x1: -62.5, z1: 20.5, x2: -62.5, z2: 33.0, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fsw_nw_f${floor}`, floor === 1 ? 'Custodian Office' : floor === 2 ? 'Specimen Prep A' : 'Hazmat Bay A', -62.5, floor, 26.75, Math.PI / 2, 2.2);
    walls.push({ x1: -57.5, z1: 20.5, x2: -57.5, z2: 33.0, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fsw_ne_f${floor}`, floor === 1 ? 'Paint & Chemical Room' : floor === 2 ? 'Specimen Prep B' : 'Hazmat Bay B', -57.5, floor, 26.75, Math.PI / 2, 2.2);
    walls.push({ x1: -70, z1: 33.0, x2: -62.5, z2: 33.0, floor });
    walls.push({ x1: -57.5, z1: 33.0, x2: -50, z2: 33.0, floor });
    walls.push({ x1: -70, z1: 37.5, x2: -60, z2: 37.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fsw_sw_f${floor}`, floor === 1 ? 'Maintenance Bay' : floor === 2 ? 'Specimen Vault' : 'Decon Chamber', -65.0, floor, 37.5, 0, 2.2);
    walls.push({ x1: -60, z1: 37.5, x2: -50, z2: 37.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fsw_se_f${floor}`, floor === 1 ? 'Tools Closet' : floor === 2 ? 'Bio Cold Room' : 'Breaker Bay', -55.0, floor, 37.5, 0, 2.2);
    walls.push({ x1: -60, z1: 37.5, x2: -60, z2: 50, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fsw_div_f${floor}`, 'West Wing Inner Pass', -60, floor, 43.75, Math.PI / 2, 2.2);

    // --- NORTH WING CORRIDOR WALLS (Z = -20.5) ---
    // Far North-West Wing (X: -70 .. -50) -> Subdivided into T-corridor + 4 prep/storage rooms
    walls.push({ x1: -70, z1: -20.5, x2: -50, z2: -20.5, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(
      `door_fnw_f${floor}`,
      floor === 1 ? 'Athletic Hall Door' : floor === 2 ? 'West Gallery Hall' : 'Robotics Wing Door',
      -60,
      floor,
      -20.5,
      0,
      2.6
    );
    walls.push({ x1: -62.5, z1: -33.0, x2: -62.5, z2: -20.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fnw_sw_f${floor}`, floor === 1 ? 'Locker Gear Room' : floor === 2 ? 'Trophy Storage' : 'Robotics Parts', -62.5, floor, -26.75, Math.PI / 2, 2.2);
    walls.push({ x1: -57.5, z1: -33.0, x2: -57.5, z2: -20.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fnw_se_f${floor}`, floor === 1 ? 'Coach Office' : floor === 2 ? 'AV Booth' : 'Optics Closet', -57.5, floor, -26.75, Math.PI / 2, 2.2);
    walls.push({ x1: -70, z1: -33.0, x2: -62.5, z2: -33.0, floor });
    walls.push({ x1: -57.5, z1: -33.0, x2: -50, z2: -33.0, floor });
    walls.push({ x1: -70, z1: -37.5, x2: -60, z2: -37.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fnw_nw_f${floor}`, floor === 1 ? 'Athletic Crates' : floor === 2 ? 'Upper Catwalk Stor' : 'Robotics Bench', -65.0, floor, -37.5, 0, 2.2);
    walls.push({ x1: -60, z1: -37.5, x2: -50, z2: -37.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fnw_ne_f${floor}`, floor === 1 ? 'Gym Mats Room' : floor === 2 ? 'Scoreboard Control' : 'Laser Prep', -55.0, floor, -37.5, 0, 2.2);
    walls.push({ x1: -60, z1: -50, x2: -60, z2: -37.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fnw_div_f${floor}`, 'North Storage Pass', -60, floor, -43.75, Math.PI / 2, 2.2);

    // Core North-West Wing (X: -50 .. -21): Gym on F1-F2, Physics Lab 302 on F3
    if (floor !== 2) {
      walls.push({ x1: -50, z1: -20.5, x2: -21, z2: -20.5, floor, hasDoorway: true, doorWidth: 3.0 });
      if (floor === 1) {
        addDoor('door_gym_f1', 'Gymnasium Double Door', -35.5, 1, -20.5, 0, 3.0, true);
      } else {
        addDoor('door_phys_f3', 'Physics Lab Door', -35.5, 3, -20.5, 0, 3.0);
      }
    }

    // Core North-East Wing (X: 21 .. 50): Cafeteria F1 / Library F2 / Principal's Archive F3
    walls.push({ x1: 21, z1: -20.5, x2: 50, z2: -20.5, floor, hasDoorway: true, doorWidth: 3.0 });
    addDoor(`door_en_f${floor}`, floor === 1 ? 'Cafeteria Door' : floor === 2 ? 'Main Library Door' : "Principal's Archive", 35.5, floor, -20.5, 0, 3.0, floor === 1);

    // Far North-East Wing (X: 50 .. 70): T-corridor & 4 interconnected Kitchen/Rare Books/Vault rooms
    walls.push({ x1: 50, z1: -20.5, x2: 70, z2: -20.5, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(
      `door_fne_f${floor}`,
      floor === 1 ? 'Kitchen Hall Door' : floor === 2 ? 'Rare Books Hall' : 'Vault Corridor Door',
      60,
      floor,
      -20.5,
      0,
      2.6
    );
    walls.push({ x1: 57.5, z1: -33.0, x2: 57.5, z2: -20.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fne_sw_f${floor}`, floor === 1 ? 'Dishwashing Bay' : floor === 2 ? 'Microfilm Room' : 'Records Room', 57.5, floor, -26.75, Math.PI / 2, 2.2);
    walls.push({ x1: 62.5, z1: -33.0, x2: 62.5, z2: -20.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fne_se_f${floor}`, floor === 1 ? 'Dry Pantry' : floor === 2 ? 'Binding Desk' : 'Case Files', 62.5, floor, -26.75, Math.PI / 2, 2.2);
    walls.push({ x1: 50, z1: -33.0, x2: 57.5, z2: -33.0, floor });
    walls.push({ x1: 62.5, z1: -33.0, x2: 70, z2: -33.0, floor });
    walls.push({ x1: 50, z1: -37.5, x2: 60, z2: -37.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fne_nw_f${floor}`, floor === 1 ? 'Kitchen Prep Room' : floor === 2 ? 'Rare Folios' : 'Evidence Vault', 55.0, floor, -37.5, 0, 2.2);
    walls.push({ x1: 60, z1: -37.5, x2: 70, z2: -37.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fne_ne_f${floor}`, floor === 1 ? 'Walk-In Cold Storage' : floor === 2 ? 'Restricted Stacks' : "Dean's Safe Room", 65.0, floor, -37.5, 0, 2.2);
    walls.push({ x1: 60, z1: -50, x2: 60, z2: -37.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_fne_div_f${floor}`, 'North Pantry Pass', 60, floor, -43.75, Math.PI / 2, 2.2);

    // --- CROSS-CORRIDOR INNER WALLS (X = -21 and X = +21) ---
    walls.push({
      x1: -21,
      z1: -50,
      x2: -21,
      z2: -20.5,
      floor,
      hasDoorway: floor === 1,
      doorWidth: 2.8,
      hasWindow: floor === 2,
    });
    if (floor === 1) {
      addDoor('door_gym_side_f1', 'Gym West Hall Door', -21, 1, -35.25, Math.PI / 2, 2.8);
    }
    walls.push({ x1: -21, z1: 20.5, x2: -21, z2: 50, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(`door_ws_side_f${floor}`, 'West Cross Door', -21, floor, 35.25, Math.PI / 2, 2.6);

    walls.push({ x1: 21, z1: -50, x2: 21, z2: -20.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_en_side_f${floor}`, 'East Wing Door', 21, floor, -35.25, Math.PI / 2, 2.8);
    walls.push({ x1: 21, z1: 20.5, x2: 21, z2: 50, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(`door_es_side_f${floor}`, 'East Hall Door', 21, floor, 35.25, Math.PI / 2, 2.6);

    // --- OUTER WING PARTITION WALLS AT X = -50 AND X = +50 ---
    // North Wing dividers (Z: -50 .. -20.5): F2 West wall overlooks Gym void, so window-only (no walk-off!)
    walls.push({
      x1: -50,
      z1: -50,
      x2: -50,
      z2: -20.5,
      floor,
      hasDoorway: floor !== 2,
      doorWidth: 2.6,
      hasWindow: floor === 2,
    });
    if (floor !== 2) {
      addDoor(`door_fnw_inner_f${floor}`, floor === 1 ? 'Gym Storage Pass' : 'Lab Annex Pass', -50, floor, -35.25, Math.PI / 2, 2.6);
    }

    walls.push({ x1: 50, z1: -50, x2: 50, z2: -20.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_fne_inner_f${floor}`, floor === 1 ? 'Kitchen Counter Pass' : 'Library Annex Pass', 50, floor, -35.25, Math.PI / 2, 2.8);

    // South Wing dividers (Z: 20.5 .. 50) connecting Outer Storage <-> Core Wings
    walls.push({ x1: -50, z1: 20.5, x2: -50, z2: 50, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(`door_fsw_inner_f${floor}`, 'West Storage Pass', -50, floor, 35.25, Math.PI / 2, 2.6);

    walls.push({ x1: 50, z1: 20.5, x2: 50, z2: 50, floor, hasDoorway: true, doorWidth: 2.6 });
    addDoor(`door_fse_inner_f${floor}`, 'East Annex Pass', 50, floor, 35.25, Math.PI / 2, 2.6);

    // --- MID-WEST CORRIDOR, CLASSROOMS & RESTROOMS (X: -41 .. -21, Z: -14.5 .. 14.5) ---
    // North boundary along North Corridor (Z=-14.5) & N-S Hallway X=-41..-35
    walls.push({ x1: -41, z1: -14.5, x2: -35, z2: -14.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_mw_hall_n_f${floor}`, 'West Side Hall North', -38.0, floor, -14.5, 0, 2.8, floor === 1);
    walls.push({ x1: -35, z1: -14.5, x2: -21, z2: -14.5, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_mw_closet_n_f${floor}`, floor === 1 ? 'Supply Closet Door' : floor === 2 ? 'Lab Records Door' : '3F Archive Closet', -28.0, floor, -14.5, 0, 2.4);

    // Mid-West Stair Corridor north/south walls (Z=-10.5 & Z=-5.5) framing X=-35..-21
    walls.push({ x1: -35, z1: -10.5, x2: -21, z2: -10.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_mw_closet_s_f${floor}`, 'Closet Hall Pass', -28.0, floor, -10.5, 0, 2.2);
    walls.push({ x1: -35, z1: -14.5, x2: -35, z2: -10.5, floor });

    walls.push({ x1: -35, z1: -5.5, x2: -21, z2: -5.5, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_mw_rm_n_f${floor}`, floor === 1 ? 'Classroom 103 Door' : floor === 2 ? 'Faculty Office Door' : 'Isolation Study Door', -28.0, floor, -5.5, 0, 2.4);

    // Partition between Classroom/Office (Z:-5.5..2.2) & West Restrooms (Z:2.2..9.8)
    walls.push({ x1: -35, z1: 2.2, x2: -21, z2: 2.2, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_mw_rest_n_f${floor}`, floor === 1 ? 'West Restroom Pass' : floor === 2 ? '2F Restroom Pass' : '3F Restroom Pass', -28.0, floor, 2.2, 0, 2.2);
    walls.push({ x1: -35, z1: 9.8, x2: -21, z2: 9.8, floor }); // Seals behind Elevator Shaft (Z:10.6..14.2)

    // West Side Hallway East Wall (X=-35, Z:-5.5..9.8) with 2 room doorways + Z=14.5 South Portal
    walls.push({ x1: -35, z1: -5.5, x2: -35, z2: 2.2, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_mw_rm_w_f${floor}`, floor === 1 ? 'Classroom 103 Side' : floor === 2 ? 'Faculty Study Door' : 'Detention 307W Door', -35, floor, -1.65, Math.PI / 2, 2.4);
    walls.push({ x1: -35, z1: 2.2, x2: -35, z2: 9.8, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_mw_rest_w_f${floor}`, `${floor}F West Restrooms`, -35, floor, 6.0, Math.PI / 2, 2.4);
    walls.push({ x1: -35, z1: 9.8, x2: -35, z2: 14.5, floor });
    walls.push({ x1: -41, z1: 14.5, x2: -35, z2: 14.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_mw_hall_s_f${floor}`, 'West Side Hall South', -38.0, floor, 14.5, 0, 2.8, floor === 1);

    // Atrium West Corridor Enclosing Wall (X=-21, Z:-14.5..14.5) split cleanly at each room boundary
    walls.push({ x1: -21, z1: -14.5, x2: -21, z2: -10.5, floor });
    walls.push({ x1: -21, z1: -10.5, x2: -21, z2: -5.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_mw_atr_f${floor}`, 'West Stair Corridor Door', -21, floor, -8.0, Math.PI / 2, 2.8, floor === 1);
    walls.push({ x1: -21, z1: -5.5, x2: -21, z2: 2.2, floor });
    walls.push({ x1: -21, z1: 2.2, x2: -21, z2: 9.8, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_mw_rest_e_f${floor}`, floor === 1 ? 'Restroom East Pass' : floor === 2 ? '2F East Hall Pass' : '3F Restroom East', -21, floor, 6.0, Math.PI / 2, 2.4);
    walls.push({ x1: -21, z1: 9.8, x2: -21, z2: 14.5, floor });

    // --- MID-EAST CORRIDOR, CLASSROOMS & RESTROOMS (X: 21 .. 41, Z: -14.5 .. 14.5) ---
    walls.push({ x1: 35, z1: -14.5, x2: 41, z2: -14.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_me_hall_n_f${floor}`, 'East Side Hall North', 38.0, floor, -14.5, 0, 2.8, floor === 1);
    walls.push({ x1: 21, z1: -14.5, x2: 35, z2: -14.5, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_me_closet_n_f${floor}`, floor === 1 ? 'Janitor Utility' : floor === 2 ? 'Server Closet' : '3F Electrical Room', 28.0, floor, -14.5, 0, 2.4);

    walls.push({ x1: 21, z1: -10.5, x2: 35, z2: -10.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_me_closet_s_f${floor}`, 'Utility Corridor Pass', 28.0, floor, -10.5, 0, 2.2);
    walls.push({ x1: 35, z1: -14.5, x2: 35, z2: -10.5, floor });

    walls.push({ x1: 21, z1: -5.5, x2: 35, z2: -5.5, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_me_rm_n_f${floor}`, floor === 1 ? "Dean's Office Door" : floor === 2 ? 'Music Practice Door' : 'Classroom 307 Door', 28.0, floor, -5.5, 0, 2.4);

    walls.push({ x1: 21, z1: 4.5, x2: 35, z2: 4.5, floor, hasDoorway: true, doorWidth: 2.2 });
    addDoor(`door_me_rm_mid_f${floor}`, 'Connecting Room Door', 28.0, floor, 4.5, 0, 2.2);
    walls.push({ x1: 21, z1: 14.5, x2: 35, z2: 14.5, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_me_rm_s_f${floor}`, floor === 1 ? 'East Restrooms Door' : floor === 2 ? 'A/V Studio Door' : '3F Restrooms Door', 28.0, floor, 14.5, 0, 2.4);
    walls.push({ x1: 35, z1: 14.5, x2: 41, z2: 14.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_me_hall_s_f${floor}`, 'East Side Hall South', 38.0, floor, 14.5, 0, 2.8, floor === 1);

    walls.push({ x1: 35, z1: -5.5, x2: 35, z2: 4.5, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_me_rm_e1_f${floor}`, floor === 1 ? "Dean's Side Door" : floor === 2 ? 'Practice Hall Door' : 'Classroom 307 East', 35, floor, -0.5, Math.PI / 2, 2.4);
    walls.push({ x1: 35, z1: 4.5, x2: 35, z2: 14.5, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_me_rm_e2_f${floor}`, floor === 1 ? 'East Restroom Side' : floor === 2 ? 'A/V Side Door' : '3F Restroom Side', 35, floor, 9.5, Math.PI / 2, 2.4);

    walls.push({ x1: 21, z1: -14.5, x2: 21, z2: -10.5, floor });
    walls.push({ x1: 21, z1: -10.5, x2: 21, z2: -5.5, floor, hasDoorway: true, doorWidth: 2.8 });
    addDoor(`door_me_atr_f${floor}`, 'East Stair Corridor Door', 21, floor, -8.0, Math.PI / 2, 2.8, floor === 1);
    walls.push({ x1: 21, z1: -5.5, x2: 21, z2: 4.5, floor });
    walls.push({ x1: 21, z1: 4.5, x2: 21, z2: 14.5, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(`door_me_atr_s_f${floor}`, floor === 1 ? 'Restroom Atrium Pass' : floor === 2 ? 'A/V Atrium Pass' : '3F Atrium East Pass', 21, floor, 9.5, Math.PI / 2, 2.4);

    // --- STAIRWELL ENCLOSURES (X = ±41 and X = ±50, Z = -14.5 .. 14.5) ---
    walls.push({ x1: -41, z1: -14.5, x2: -41, z2: -1.5, floor, hasDoorway: true, doorWidth: 3.4 });
    walls.push({ x1: -41, z1: -1.5, x2: -41, z2: 14.5, floor });
    walls.push({ x1: -50, z1: -14.5, x2: -50, z2: 14.5, floor });

    walls.push({ x1: 41, z1: -14.5, x2: 41, z2: -1.5, floor, hasDoorway: true, doorWidth: 3.4 });
    walls.push({ x1: 41, z1: -1.5, x2: 41, z2: 14.5, floor });
    walls.push({ x1: 50, z1: -14.5, x2: 50, z2: 14.5, floor });

    if (floor === 1) {
      walls.push({ x1: -49.8, z1: -1.5, x2: -41, z2: -1.5, floor: 1 });
      walls.push({ x1: 41, z1: -1.5, x2: 49.8, z2: -1.5, floor: 1 });
    }

    // --- OUTER WEST & EAST CLASSROOMS / OFFICES (X: -70..-56 and X: 56..70, Z: -14.5..14.5) ---
    walls.push({ x1: -56, z1: -14.5, x2: -56, z2: 0, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(
      `door_omw_n_f${floor}`,
      floor === 1 ? 'Boiler Storage Door' : floor === 2 ? 'Faculty Workroom' : 'Darkroom Lab Door',
      -56,
      floor,
      -7.25,
      Math.PI / 2,
      2.4
    );
    walls.push({ x1: -56, z1: 0, x2: -56, z2: 14.5, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(
      `door_omw_s_f${floor}`,
      floor === 1 ? 'Room 101 Door' : floor === 2 ? 'Room 203 Door' : 'Room 305 Door',
      -56,
      floor,
      7.25,
      Math.PI / 2,
      2.4
    );
    walls.push({ x1: -70, z1: 0, x2: -56, z2: 0, floor });

    walls.push({ x1: 56, z1: -14.5, x2: 56, z2: 0, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(
      `door_ome_n_f${floor}`,
      floor === 1 ? "Nurse's Infirmary Door" : floor === 2 ? 'Counseling Office' : 'Security Control Door',
      56,
      floor,
      -7.25,
      Math.PI / 2,
      2.4
    );
    walls.push({ x1: 56, z1: 0, x2: 56, z2: 14.5, floor, hasDoorway: true, doorWidth: 2.4 });
    addDoor(
      `door_ome_s_f${floor}`,
      floor === 1 ? 'Room 102 Door' : floor === 2 ? 'Room 204 Door' : 'Room 306 Door',
      56,
      floor,
      7.25,
      Math.PI / 2,
      2.4
    );
    walls.push({ x1: 56, z1: 0, x2: 70, z2: 0, floor });
  }

  // Exit Gate Door at South Main Entrance (Floor 1, X=0, Z=50)
  addDoor('door_main_exit', 'Main School Exit (Requires 3 Keycards)', 0, 1, 50, 0, 3.6, false, true);

  // ---------------------------------------------------------------------------
  // 4. LARGE HIDING LOCKERS (Wall-flush across all 3 floors & expanded wings)
  // ---------------------------------------------------------------------------
  const lockersSpec: LockerSpawnSpec[] = [
    // Floor 1
    { id: 'locker_f1_w1', label: 'West Hall Locker', x: -40.25, y: 0, z: 6.0, rotY: Math.PI / 2 },
    { id: 'locker_f1_s1', label: 'South Hall Locker', x: -29.0, y: 0, z: 19.75, rotY: Math.PI },
    { id: 'locker_f1_e1', label: 'Cafeteria Locker', x: 21.75, y: 0, z: -25.0, rotY: Math.PI / 2 },
    { id: 'locker_f1_gym', label: 'Gymnasium Locker', x: -49.25, y: 0, z: -25.0, rotY: Math.PI / 2 },
    { id: 'locker_f1_lh', label: 'Locker Hall Cabinet', x: -49.25, y: 0, z: 27.0, rotY: Math.PI / 2 },
    { id: 'locker_f1_ow', label: 'West Outer Hall Locker', x: -55.25, y: 0, z: 12.0, rotY: Math.PI / 2 },
    { id: 'locker_f1_kit', label: 'Kitchen Pantry Locker', x: 69.25, y: 0, z: -42.0, rotY: -Math.PI / 2 },
    // Floor 2
    { id: 'locker_f2_n1', label: 'Upper Hall Locker', x: -11.0, y: 5, z: -19.75, rotY: 0 },
    { id: 'locker_f2_bio', label: 'Bio Lab Cabinet', x: -49.25, y: 5, z: 27.0, rotY: Math.PI / 2 },
    { id: 'locker_f2_lib', label: 'Library Locker', x: 26.5, y: 5, z: -21.25, rotY: Math.PI },
    { id: 'locker_f2_e1', label: 'East Lounge Locker', x: 40.25, y: 5, z: 6.0, rotY: -Math.PI / 2 },
    { id: 'locker_f2_oe', label: 'East Outer Hall Locker', x: 55.25, y: 5, z: 12.0, rotY: -Math.PI / 2 },
    { id: 'locker_f2_spec', label: 'Specimen Storage Locker', x: -69.25, y: 5, z: 42.0, rotY: Math.PI / 2 },
    // Floor 3
    { id: 'locker_f3_s1', label: '3F Hall Locker', x: 11.0, y: 10, z: 19.75, rotY: Math.PI },
    { id: 'locker_f3_w1', label: 'Physics Locker', x: -49.25, y: 10, z: -42.0, rotY: Math.PI / 2 },
    { id: 'locker_f3_e1', label: 'Archive Cabinet', x: 49.25, y: 10, z: -42.0, rotY: -Math.PI / 2 },
    { id: 'locker_f3_ow', label: '3F West Hall Locker', x: -55.25, y: 10, z: -12.0, rotY: Math.PI / 2 },
    { id: 'locker_f3_sec', label: 'Security Vault Locker', x: 69.25, y: 10, z: -2.0, rotY: -Math.PI / 2 },
  ];
  lockers.push(...lockersSpec);

  // ---------------------------------------------------------------------------
  // 5. 3 SECURITY KEYCARDS (1 per Floor, deep inside core horror sectors)
  // ---------------------------------------------------------------------------
  const keycards: KeycardSpawnSpec[] = [
    {
      id: 'keycard_f1',
      label: 'Keycard I · Gymnasium Court',
      floor: 1,
      zone: 'Grand Gymnasium',
      x: -36.0,
      y: 0.9,
      z: -35.0,
    },
    {
      id: 'keycard_f2',
      label: 'Keycard II · Biology Containment',
      floor: 2,
      zone: 'Biology & Containment Lab',
      x: -36.0,
      y: 5.9,
      z: 36.0,
    },
    {
      id: 'keycard_f3',
      label: "Keycard III · Principal's Archive",
      floor: 3,
      zone: "Principal's Archive",
      x: 37.0,
      y: 10.9,
      z: -35.0,
    },
  ];

  // ---------------------------------------------------------------------------
  // 6. NAMED ROOM ZONES (All 3 Floors — Granular Corridors, Offices, Restrooms & Classrooms)
  // ---------------------------------------------------------------------------
  const zones: RoomZone[] = [
    // Floor 1
    { floor: 1, name: 'Athletic Crates (1F)', minX: -70, maxX: -60, minZ: -50, maxZ: -37.5 },
    { floor: 1, name: 'Gym Mats Storage (1F)', minX: -60, maxX: -50, minZ: -50, maxZ: -37.5 },
    { floor: 1, name: 'Athletic Wing Hall (1F)', minX: -70, maxX: -50, minZ: -37.5, maxZ: -33.0 },
    { floor: 1, name: 'Locker Gear Room (1F)', minX: -70, maxX: -62.5, minZ: -33.0, maxZ: -20.5 },
    { floor: 1, name: 'Coach Office (1F)', minX: -57.5, maxX: -50, minZ: -33.0, maxZ: -20.5 },
    { floor: 1, name: 'Grand Gymnasium', minX: -50, maxX: -21, minZ: -50, maxZ: -20.5 },
    { floor: 1, name: 'Indoor Courtyard', minX: -15, maxX: 15, minZ: -50, maxZ: -20.5 },
    { floor: 1, name: 'Cafeteria', minX: 21, maxX: 50, minZ: -50, maxZ: -20.5 },
    { floor: 1, name: 'Kitchen Prep Room', minX: 50, maxX: 60, minZ: -50, maxZ: -37.5 },
    { floor: 1, name: 'Cold Storage Pantry', minX: 60, maxX: 70, minZ: -50, maxZ: -37.5 },
    { floor: 1, name: 'Dishwashing Bay', minX: 50, maxX: 57.5, minZ: -33.0, maxZ: -20.5 },
    { floor: 1, name: 'Dry Pantry', minX: 62.5, maxX: 70, minZ: -33.0, maxZ: -20.5 },
    { floor: 1, name: 'School Kitchen Corridor', minX: 50, maxX: 70, minZ: -37.5, maxZ: -20.5 },
    { floor: 1, name: 'Boiler & Janitor Storage', minX: -70, maxX: -56, minZ: -14.5, maxZ: 0 },
    { floor: 1, name: 'Classroom 101', minX: -70, maxX: -56, minZ: 0, maxZ: 14.5 },
    { floor: 1, name: 'West Side Hall (1F)', minX: -41, maxX: -35, minZ: -14.5, maxZ: 14.5 },
    { floor: 1, name: 'Supply Closet (1F)', minX: -35, maxX: -21, minZ: -14.5, maxZ: -10.5 },
    { floor: 1, name: 'Classroom 103', minX: -35, maxX: -21, minZ: -5.5, maxZ: 2.2 },
    { floor: 1, name: 'West Restrooms (1F)', minX: -35, maxX: -21, minZ: 2.2, maxZ: 9.8 },
    { floor: 1, name: 'Mid-West Stair Corridor', minX: -35, maxX: -21, minZ: -10.5, maxZ: -5.5 },
    { floor: 1, name: 'Janitor Utility (1F)', minX: 21, maxX: 35, minZ: -14.5, maxZ: -10.5 },
    { floor: 1, name: "Dean's Office (1F)", minX: 21, maxX: 35, minZ: -5.5, maxZ: 4.5 },
    { floor: 1, name: 'East Restrooms (1F)', minX: 21, maxX: 35, minZ: 4.5, maxZ: 14.5 },
    { floor: 1, name: 'East Side Hall (1F)', minX: 35, maxX: 41, minZ: -14.5, maxZ: 14.5 },
    { floor: 1, name: 'Mid-East Stair Corridor', minX: 21, maxX: 35, minZ: -10.5, maxZ: -5.5 },
    { floor: 1, name: "Nurse's Infirmary", minX: 56, maxX: 70, minZ: -14.5, maxZ: 0 },
    { floor: 1, name: 'Classroom 102', minX: 56, maxX: 70, minZ: 0, maxZ: 14.5 },
    { floor: 1, name: 'Passenger Elevator', minX: -26.8, maxX: -23.2, minZ: 10.6, maxZ: 14.2 },
    { floor: 1, name: 'Central Atrium', minX: -15, maxX: 15, minZ: -14.5, maxZ: 14.5 },
    { floor: 1, name: 'Custodian Office', minX: -70, maxX: -62.5, minZ: 20.5, maxZ: 33.0 },
    { floor: 1, name: 'Chemical Supply (1F)', minX: -57.5, maxX: -50, minZ: 20.5, maxZ: 33.0 },
    { floor: 1, name: 'Maintenance Bay', minX: -70, maxX: -60, minZ: 37.5, maxZ: 50 },
    { floor: 1, name: 'Tools Storage (1F)', minX: -60, maxX: -50, minZ: 37.5, maxZ: 50 },
    { floor: 1, name: 'West Storage Corridor', minX: -70, maxX: -50, minZ: 20.5, maxZ: 50 },
    { floor: 1, name: 'Locker Hall', minX: -50, maxX: -21, minZ: 20.5, maxZ: 50 },
    { floor: 1, name: 'West Annex Hall (1F)', minX: -21, maxX: -15, minZ: 20.5, maxZ: 50 },
    { floor: 1, name: 'Reception & Main Foyer', minX: -15, maxX: 0, minZ: 20.5, maxZ: 50 },
    { floor: 1, name: 'Admin Wing', minX: 0, maxX: 15, minZ: 20.5, maxZ: 50 },
    { floor: 1, name: 'East Annex Hall (1F)', minX: 15, maxX: 21, minZ: 20.5, maxZ: 50 },
    { floor: 1, name: 'Band & Auditorium', minX: 21, maxX: 50, minZ: 20.5, maxZ: 50 },
    { floor: 1, name: 'Costume Closet (1F)', minX: 50, maxX: 57.5, minZ: 20.5, maxZ: 33.0 },
    { floor: 1, name: 'Stage Rigging (1F)', minX: 62.5, maxX: 70, minZ: 20.5, maxZ: 33.0 },
    { floor: 1, name: 'Prop Workshop', minX: 50, maxX: 60, minZ: 37.5, maxZ: 50 },
    { floor: 1, name: 'Backstage Prop Storage', minX: 60, maxX: 70, minZ: 37.5, maxZ: 50 },
    { floor: 1, name: 'East Stage Corridor', minX: 50, maxX: 70, minZ: 20.5, maxZ: 50 },

    // Floor 2
    { floor: 2, name: 'West Gallery Catwalk (2F)', minX: -70, maxX: -60, minZ: -50, maxZ: -37.5 },
    { floor: 2, name: 'Scoreboard Control (2F)', minX: -60, maxX: -50, minZ: -50, maxZ: -37.5 },
    { floor: 2, name: 'Trophy & AV Annex (2F)', minX: -70, maxX: -50, minZ: -37.5, maxZ: -20.5 },
    { floor: 2, name: 'Gymnasium Mezzanine', minX: -21, maxX: -15, minZ: -50, maxZ: -20.5 },
    { floor: 2, name: 'Main Library', minX: 21, maxX: 50, minZ: -50, maxZ: -20.5 },
    { floor: 2, name: 'Rare Folios Vault (2F)', minX: 50, maxX: 60, minZ: -50, maxZ: -37.5 },
    { floor: 2, name: 'Restricted Stacks (2F)', minX: 60, maxX: 70, minZ: -50, maxZ: -37.5 },
    { floor: 2, name: 'Rare Books Annex (2F)', minX: 50, maxX: 70, minZ: -37.5, maxZ: -20.5 },
    { floor: 2, name: 'Faculty Workroom', minX: -70, maxX: -56, minZ: -14.5, maxZ: 0 },
    { floor: 2, name: 'Classroom 203', minX: -70, maxX: -56, minZ: 0, maxZ: 14.5 },
    { floor: 2, name: 'West Side Hall (2F)', minX: -41, maxX: -35, minZ: -14.5, maxZ: 14.5 },
    { floor: 2, name: 'Lab Records Closet (2F)', minX: -35, maxX: -21, minZ: -14.5, maxZ: -10.5 },
    { floor: 2, name: 'Faculty Study Office (2F)', minX: -35, maxX: -21, minZ: -5.5, maxZ: 2.2 },
    { floor: 2, name: 'West Restrooms (2F)', minX: -35, maxX: -21, minZ: 2.2, maxZ: 9.8 },
    { floor: 2, name: 'Mid-West Stair Corridor (2F)', minX: -35, maxX: -21, minZ: -10.5, maxZ: -5.5 },
    { floor: 2, name: 'Server Closet (2F)', minX: 21, maxX: 35, minZ: -14.5, maxZ: -10.5 },
    { floor: 2, name: 'Music Practice Room', minX: 21, maxX: 35, minZ: -5.5, maxZ: 4.5 },
    { floor: 2, name: 'Audio-Visual Studio (2F)', minX: 21, maxX: 35, minZ: 4.5, maxZ: 14.5 },
    { floor: 2, name: 'East Side Hall (2F)', minX: 35, maxX: 41, minZ: -14.5, maxZ: 14.5 },
    { floor: 2, name: 'Mid-East Stair Corridor (2F)', minX: 21, maxX: 35, minZ: -10.5, maxZ: -5.5 },
    { floor: 2, name: 'Counseling Office', minX: 56, maxX: 70, minZ: -14.5, maxZ: 0 },
    { floor: 2, name: 'Classroom 204', minX: 56, maxX: 70, minZ: 0, maxZ: 14.5 },
    { floor: 2, name: 'Passenger Elevator', minX: -26.8, maxX: -23.2, minZ: 10.6, maxZ: 14.2 },
    { floor: 2, name: 'Atrium Balcony (2F)', minX: -15, maxX: 15, minZ: -14.5, maxZ: 14.5 },
    { floor: 2, name: 'Specimen Prep (2F)', minX: -70, maxX: -50, minZ: 20.5, maxZ: 33.0 },
    { floor: 2, name: 'Specimen Vault (2F)', minX: -70, maxX: -50, minZ: 33.0, maxZ: 50 },
    { floor: 2, name: 'Biology & Containment Lab', minX: -50, maxX: -21, minZ: 20.5, maxZ: 50 },
    { floor: 2, name: 'West Annex Hall (2F)', minX: -21, maxX: -15, minZ: 20.5, maxZ: 50 },
    { floor: 2, name: 'Classroom 201', minX: -15, maxX: 0, minZ: 20.5, maxZ: 50 },
    { floor: 2, name: 'Classroom 202', minX: 0, maxX: 15, minZ: 20.5, maxZ: 50 },
    { floor: 2, name: 'East Annex Hall (2F)', minX: 15, maxX: 21, minZ: 20.5, maxZ: 50 },
    { floor: 2, name: 'Classroom 205', minX: 21, maxX: 32.8, minZ: 20.5, maxZ: 33.0 },
    { floor: 2, name: 'Classroom 206', minX: 38.2, maxX: 50, minZ: 20.5, maxZ: 33.0 },
    { floor: 2, name: 'Seminar Room 2A', minX: 21, maxX: 35.5, minZ: 37.5, maxZ: 50 },
    { floor: 2, name: 'Seminar Room 2B', minX: 35.5, maxX: 50, minZ: 37.5, maxZ: 50 },
    { floor: 2, name: 'Study Wing Corridor (2F)', minX: 21, maxX: 50, minZ: 20.5, maxZ: 50 },
    { floor: 2, name: 'Staff Lounge (2F)', minX: 50, maxX: 70, minZ: 20.5, maxZ: 37.5 },
    { floor: 2, name: 'Faculty Lounge', minX: 50, maxX: 70, minZ: 37.5, maxZ: 50 },

    // Floor 3
    { floor: 3, name: 'Robotics Bench (3F)', minX: -70, maxX: -60, minZ: -50, maxZ: -37.5 },
    { floor: 3, name: 'Laser Prep Lab (3F)', minX: -60, maxX: -50, minZ: -50, maxZ: -37.5 },
    { floor: 3, name: 'Robotics & Lab Prep (3F)', minX: -70, maxX: -50, minZ: -37.5, maxZ: -20.5 },
    { floor: 3, name: 'Physics Lab 302', minX: -50, maxX: -21, minZ: -50, maxZ: -20.5 },
    { floor: 3, name: "Principal's Archive", minX: 21, maxX: 50, minZ: -50, maxZ: -20.5 },
    { floor: 3, name: 'Evidence Vault (3F)', minX: 50, maxX: 60, minZ: -50, maxZ: -37.5 },
    { floor: 3, name: "Dean's Safe Room (3F)", minX: 60, maxX: 70, minZ: -50, maxZ: -37.5 },
    { floor: 3, name: 'Archive Document Vault', minX: 50, maxX: 70, minZ: -37.5, maxZ: -20.5 },
    { floor: 3, name: 'Chemical Darkroom (3F)', minX: -70, maxX: -56, minZ: -14.5, maxZ: 0 },
    { floor: 3, name: 'Classroom 305', minX: -70, maxX: -56, minZ: 0, maxZ: 14.5 },
    { floor: 3, name: 'West Side Hall (3F)', minX: -41, maxX: -35, minZ: -14.5, maxZ: 14.5 },
    { floor: 3, name: '3F Archive Closet', minX: -35, maxX: -21, minZ: -14.5, maxZ: -10.5 },
    { floor: 3, name: 'Isolation Study (3F)', minX: -35, maxX: -21, minZ: -5.5, maxZ: 2.2 },
    { floor: 3, name: 'West Restrooms (3F)', minX: -35, maxX: -21, minZ: 2.2, maxZ: 9.8 },
    { floor: 3, name: 'Mid-West Stair Corridor (3F)', minX: -35, maxX: -21, minZ: -10.5, maxZ: -5.5 },
    { floor: 3, name: '3F Electrical Room', minX: 21, maxX: 35, minZ: -14.5, maxZ: -10.5 },
    { floor: 3, name: 'Detention Classroom 307', minX: 21, maxX: 35, minZ: -5.5, maxZ: 4.5 },
    { floor: 3, name: 'East Restrooms (3F)', minX: 21, maxX: 35, minZ: 4.5, maxZ: 14.5 },
    { floor: 3, name: 'East Side Hall (3F)', minX: 35, maxX: 41, minZ: -14.5, maxZ: 14.5 },
    { floor: 3, name: 'Mid-East Stair Corridor (3F)', minX: 21, maxX: 35, minZ: -10.5, maxZ: -5.5 },
    { floor: 3, name: 'Security Control Room', minX: 56, maxX: 70, minZ: -14.5, maxZ: 0 },
    { floor: 3, name: 'Classroom 306', minX: 56, maxX: 70, minZ: 0, maxZ: 14.5 },
    { floor: 3, name: 'Passenger Elevator', minX: -26.8, maxX: -23.2, minZ: 10.6, maxZ: 14.2 },
    { floor: 3, name: 'Atrium Balcony (3F)', minX: -15, maxX: 15, minZ: -14.5, maxZ: 14.5 },
    { floor: 3, name: 'Hazmat Bays (3F)', minX: -70, maxX: -50, minZ: 20.5, maxZ: 33.0 },
    { floor: 3, name: 'Decon & Breaker Rooms (3F)', minX: -70, maxX: -50, minZ: 33.0, maxZ: 50 },
    { floor: 3, name: 'Chemistry Lab 301', minX: -50, maxX: -21, minZ: 20.5, maxZ: 50 },
    { floor: 3, name: 'West Annex Hall (3F)', minX: -21, maxX: -15, minZ: 20.5, maxZ: 50 },
    { floor: 3, name: 'Art Studio (3F)', minX: -15, maxX: 0, minZ: 20.5, maxZ: 50 },
    { floor: 3, name: 'Computer Lab 303', minX: 0, maxX: 15, minZ: 20.5, maxZ: 50 },
    { floor: 3, name: 'East Annex Hall (3F)', minX: 15, maxX: 21, minZ: 20.5, maxZ: 50 },
    { floor: 3, name: 'Classroom 308', minX: 21, maxX: 32.8, minZ: 20.5, maxZ: 33.0 },
    { floor: 3, name: 'Classroom 309', minX: 38.2, maxX: 50, minZ: 20.5, maxZ: 33.0 },
    { floor: 3, name: 'Lecture Hall 304A', minX: 21, maxX: 35.5, minZ: 37.5, maxZ: 50 },
    { floor: 3, name: 'Lecture Hall 304B', minX: 35.5, maxX: 50, minZ: 37.5, maxZ: 50 },
    { floor: 3, name: 'Lecture Wing Corridor (3F)', minX: 21, maxX: 50, minZ: 20.5, maxZ: 50 },
    { floor: 3, name: 'Electrical & HVAC (3F)', minX: 50, maxX: 70, minZ: 20.5, maxZ: 37.5 },
    { floor: 3, name: 'Roof Utility Storage', minX: 50, maxX: 70, minZ: 37.5, maxZ: 50 },
  ];

  // ---------------------------------------------------------------------------
  // 7. 3D MULTI-FLOOR NAVIGATION GRAPH (Expanded Corridors & Subdivided Classrooms)
  // ---------------------------------------------------------------------------
  const navNodes = new Map<string, NavNode>();
  const addNode = (
    id: string,
    x: number,
    y: number,
    z: number,
    floor: 1 | 2 | 3,
    zone: string,
    isRoom = false
  ) => {
    navNodes.set(id, { id, x, y, z, floor, zone, neighbors: [], isRoom });
  };
  const link = (a: string, b: string) => {
    const na = navNodes.get(a);
    const nb = navNodes.get(b);
    if (!na || !nb) return;
    if (!na.neighbors.includes(b)) na.neighbors.push(b);
    if (!nb.neighbors.includes(a)) nb.neighbors.push(a);
  };

  // Shared Floor Wing Corridor + Subdivided Wing Node Generator
  const addWingNodesAndLinks = (fl: 1 | 2 | 3, fy: number) => {
    // South Annex Inter-Wing Corridors (X=-18 and X=18, Z=17.5..35.25)
    addNode(`f${fl}_cor_s_wa`, -18, fy, 35.25, fl, `${fl}F West Annex Hall`);
    addNode(`f${fl}_cor_s_ea`, 18, fy, 35.25, fl, `${fl}F East Annex Hall`);
    link(`f${fl}_cor_sw`, `f${fl}_cor_s_wa`);
    link(`f${fl}_cor_se`, `f${fl}_cor_s_ea`);

    // Mid-West Corridors, Supply Closet, Classroom & Restrooms (X=-41..-21, Z=-14.5..14.5)
    addNode(`f${fl}_mw_hall_n`, -38.0, fy, -17.5, fl, `${fl}F North-West Hall`);
    addNode(`f${fl}_mw_hall_st`, -38.0, fy, -8.0, fl, `${fl}F West Side Hall`);
    addNode(`f${fl}_mw_hall_mid`, -38.0, fy, -1.65, fl, `${fl}F West Side Hall`);
    addNode(`f${fl}_mw_hall_r`, -38.0, fy, 6.0, fl, `${fl}F West Side Hall`);
    addNode(`f${fl}_mw_hall_s`, -38.0, fy, 17.5, fl, `${fl}F West Side Hall`);
    addNode(`f${fl}_mw_cor_c`, -28.0, fy, -8.0, fl, `${fl}F Mid-West Corridor`);
    addNode(`f${fl}_cor_w_n8`, -18.0, fy, -8.0, fl, `${fl}F Atrium West Hall`);
    addNode(`f${fl}_cor_w_p6`, -18.0, fy, 6.0, fl, `${fl}F Atrium West Hall`);
    addNode(`f${fl}_mw_closet`, -28.0, fy, -12.5, fl, `${fl}F Supply Closet`, true);
    addNode(`f${fl}_mw_rm`, -28.0, fy, -1.65, fl, `${fl}F Mid-West Classroom`, true);
    addNode(`f${fl}_mw_rest`, -28.0, fy, 6.0, fl, `${fl}F West Restrooms`, true);
    addNode(`f${fl}_cor_n_mw`, -28.0, fy, -17.5, fl, `${fl}F North Corridor`);

    link(`f${fl}_cor_nw`, `f${fl}_cor_n_mw`);
    link(`f${fl}_cor_n_mw`, `f${fl}_mw_hall_n`);
    link(`f${fl}_mw_hall_n`, `f${fl}_mw_hall_st`);
    link(`f${fl}_mw_hall_st`, `f${fl}_mw_hall_mid`);
    link(`f${fl}_mw_hall_mid`, `f${fl}_mw_hall_r`);
    link(`f${fl}_mw_hall_r`, `f${fl}_mw_hall_s`);
    link(`f${fl}_cor_w_far`, `f${fl}_mw_hall_s`);
    link(`f${fl}_cor_ow_s`, `f${fl}_mw_hall_s`);

    link(`f${fl}_mw_hall_st`, `f${fl}_mw_cor_c`);
    link(`f${fl}_mw_cor_c`, `f${fl}_cor_w_n8`);
    link(`f${fl}_cor_nw`, `f${fl}_cor_w_n8`);
    link(`f${fl}_cor_w_n8`, `f${fl}_cor_w_mid`);
    link(`f${fl}_cor_w_mid`, `f${fl}_cor_w_p6`);
    link(`f${fl}_cor_w_p6`, `f${fl}_cor_sw`);

    link(`f${fl}_cor_n_mw`, `f${fl}_mw_closet`);
    link(`f${fl}_mw_cor_c`, `f${fl}_mw_closet`);
    link(`f${fl}_mw_cor_c`, `f${fl}_mw_rm`);
    link(`f${fl}_mw_hall_mid`, `f${fl}_mw_rm`);
    link(`f${fl}_mw_rm`, `f${fl}_mw_rest`);
    link(`f${fl}_mw_hall_r`, `f${fl}_mw_rest`);
    link(`f${fl}_cor_w_p6`, `f${fl}_mw_rest`);

    // Mid-East Corridors, Utility Closet, Classroom/Office & Restrooms (X=21..41, Z=-14.5..14.5)
    addNode(`f${fl}_me_hall_n`, 38.0, fy, -17.5, fl, `${fl}F North-East Hall`);
    addNode(`f${fl}_me_hall_st`, 38.0, fy, -8.0, fl, `${fl}F East Side Hall`);
    addNode(`f${fl}_me_hall_mid`, 38.0, fy, -0.5, fl, `${fl}F East Side Hall`);
    addNode(`f${fl}_me_hall_r`, 38.0, fy, 9.5, fl, `${fl}F East Side Hall`);
    addNode(`f${fl}_me_hall_s`, 38.0, fy, 17.5, fl, `${fl}F East Side Hall`);
    addNode(`f${fl}_me_cor_c`, 28.0, fy, -8.0, fl, `${fl}F Mid-East Corridor`);
    addNode(`f${fl}_cor_e_n8`, 18.0, fy, -8.0, fl, `${fl}F Atrium East Hall`);
    addNode(`f${fl}_cor_e_p9`, 18.0, fy, 9.5, fl, `${fl}F Atrium East Hall`);
    addNode(`f${fl}_me_closet`, 28.0, fy, -12.5, fl, `${fl}F Utility Closet`, true);
    addNode(`f${fl}_me_rm`, 28.0, fy, -0.5, fl, `${fl}F Mid-East Office`, true);
    addNode(`f${fl}_me_rest`, 28.0, fy, 9.5, fl, `${fl}F East Restrooms`, true);
    addNode(`f${fl}_cor_n_me`, 28.0, fy, -17.5, fl, `${fl}F North Corridor`);
    addNode(`f${fl}_cor_s_me`, 28.0, fy, 17.5, fl, `${fl}F South Corridor`);

    link(`f${fl}_cor_ne`, `f${fl}_cor_n_me`);
    link(`f${fl}_cor_n_me`, `f${fl}_me_hall_n`);
    link(`f${fl}_me_hall_n`, `f${fl}_me_hall_st`);
    link(`f${fl}_me_hall_st`, `f${fl}_me_hall_mid`);
    link(`f${fl}_me_hall_mid`, `f${fl}_me_hall_r`);
    link(`f${fl}_me_hall_r`, `f${fl}_me_hall_s`);
    link(`f${fl}_cor_e_far`, `f${fl}_me_hall_s`);
    link(`f${fl}_cor_s_me`, `f${fl}_cor_e_far`);
    link(`f${fl}_cor_se`, `f${fl}_cor_s_me`);

    link(`f${fl}_me_hall_st`, `f${fl}_me_cor_c`);
    link(`f${fl}_me_cor_c`, `f${fl}_cor_e_n8`);
    link(`f${fl}_cor_ne`, `f${fl}_cor_e_n8`);
    link(`f${fl}_cor_e_n8`, `f${fl}_cor_e_mid`);
    link(`f${fl}_cor_e_mid`, `f${fl}_cor_e_p9`);
    link(`f${fl}_cor_e_p9`, `f${fl}_cor_se`);

    link(`f${fl}_cor_n_me`, `f${fl}_me_closet`);
    link(`f${fl}_me_cor_c`, `f${fl}_me_closet`);
    link(`f${fl}_me_cor_c`, `f${fl}_me_rm`);
    link(`f${fl}_me_hall_mid`, `f${fl}_me_rm`);
    link(`f${fl}_me_rm`, `f${fl}_me_rest`);
    link(`f${fl}_me_hall_r`, `f${fl}_me_rest`);
    link(`f${fl}_cor_e_p9`, `f${fl}_me_rest`);
    link(`f${fl}_cor_s_me`, `f${fl}_me_rest`);

    // Far South-West T-Corridor + 4 Subdivided Rooms
    addNode(`f${fl}_fsw_cor_n`, -60.0, fy, 26.75, fl, `${fl}F West Storage Hall`);
    addNode(`f${fl}_fsw_cor_c`, -60.0, fy, 35.25, fl, `${fl}F West Storage Cross`);
    addNode(`f${fl}_fsw_cor_w`, -65.0, fy, 35.25, fl, `${fl}F West Storage Cross`);
    addNode(`f${fl}_fsw_cor_e`, -55.0, fy, 35.25, fl, `${fl}F West Storage Cross`);
    addNode(`f${fl}_fsw_nw`, -66.0, fy, 26.75, fl, `${fl}F West Storage NW`, true);
    addNode(`f${fl}_fsw_ne`, -54.0, fy, 26.75, fl, `${fl}F West Storage NE`, true);
    addNode(`f${fl}_fsw_sw`, -65.0, fy, 43.75, fl, `${fl}F West Storage SW`, true);
    addNode(`f${fl}_fsw_se`, -55.0, fy, 43.75, fl, `${fl}F West Storage SE`, true);

    link(`f${fl}_cor_ow_fs`, `f${fl}_fsw_cor_n`);
    link(`f${fl}_fsw_cor_n`, `f${fl}_fsw_cor_c`);
    link(`f${fl}_fsw_cor_c`, `f${fl}_fsw_cor_w`);
    link(`f${fl}_fsw_cor_c`, `f${fl}_fsw_cor_e`);
    link(`f${fl}_fsw_cor_n`, `f${fl}_fsw_nw`);
    link(`f${fl}_fsw_cor_n`, `f${fl}_fsw_ne`);
    link(`f${fl}_fsw_cor_w`, `f${fl}_fsw_sw`);
    link(`f${fl}_fsw_cor_e`, `f${fl}_fsw_se`);
    link(`f${fl}_fsw_sw`, `f${fl}_fsw_se`);

    // Far South-East T-Corridor + 4 Subdivided Rooms
    addNode(`f${fl}_fse_cor_n`, 60.0, fy, 26.75, fl, `${fl}F East Wing Hall`);
    addNode(`f${fl}_fse_cor_c`, 60.0, fy, 35.25, fl, `${fl}F East Wing Cross`);
    addNode(`f${fl}_fse_cor_w`, 55.0, fy, 35.25, fl, `${fl}F East Wing Cross`);
    addNode(`f${fl}_fse_cor_e`, 65.0, fy, 35.25, fl, `${fl}F East Wing Cross`);
    addNode(`f${fl}_fse_nw`, 54.0, fy, 26.75, fl, `${fl}F East Annex NW`, true);
    addNode(`f${fl}_fse_ne`, 66.0, fy, 26.75, fl, `${fl}F East Annex NE`, true);
    addNode(`f${fl}_fse_sw`, 55.0, fy, 43.75, fl, `${fl}F East Annex SW`, true);
    addNode(`f${fl}_fse_se`, 65.0, fy, 43.75, fl, `${fl}F East Annex SE`, true);

    link(`f${fl}_cor_oe_fs`, `f${fl}_fse_cor_n`);
    link(`f${fl}_fse_cor_n`, `f${fl}_fse_cor_c`);
    link(`f${fl}_fse_cor_c`, `f${fl}_fse_cor_w`);
    link(`f${fl}_fse_cor_c`, `f${fl}_fse_cor_e`);
    link(`f${fl}_fse_cor_n`, `f${fl}_fse_nw`);
    link(`f${fl}_fse_cor_n`, `f${fl}_fse_ne`);
    link(`f${fl}_fse_cor_w`, `f${fl}_fse_sw`);
    link(`f${fl}_fse_cor_e`, `f${fl}_fse_se`);
    link(`f${fl}_fse_sw`, `f${fl}_fse_se`);

    // Far North-West T-Corridor + 4 Subdivided Rooms
    addNode(`f${fl}_fnw_cor_s`, -60.0, fy, -26.75, fl, `${fl}F NW Annex Hall`);
    addNode(`f${fl}_fnw_cor_c`, -60.0, fy, -35.25, fl, `${fl}F NW Annex Cross`);
    addNode(`f${fl}_fnw_cor_w`, -65.0, fy, -35.25, fl, `${fl}F NW Annex Cross`);
    addNode(`f${fl}_fnw_cor_e`, -55.0, fy, -35.25, fl, `${fl}F NW Annex Cross`);
    addNode(`f${fl}_fnw_sw`, -66.0, fy, -26.75, fl, `${fl}F NW Room SW`, true);
    addNode(`f${fl}_fnw_se`, -54.0, fy, -26.75, fl, `${fl}F NW Room SE`, true);
    addNode(`f${fl}_fnw_nw`, -65.0, fy, -43.75, fl, `${fl}F NW Room NW`, true);
    addNode(`f${fl}_fnw_ne`, -55.0, fy, -43.75, fl, `${fl}F NW Room NE`, true);

    link(`f${fl}_cor_ow_fn`, `f${fl}_fnw_cor_s`);
    link(`f${fl}_fnw_cor_s`, `f${fl}_fnw_cor_c`);
    link(`f${fl}_fnw_cor_c`, `f${fl}_fnw_cor_w`);
    link(`f${fl}_fnw_cor_c`, `f${fl}_fnw_cor_e`);
    link(`f${fl}_fnw_cor_s`, `f${fl}_fnw_sw`);
    link(`f${fl}_fnw_cor_s`, `f${fl}_fnw_se`);
    link(`f${fl}_fnw_cor_w`, `f${fl}_fnw_nw`);
    link(`f${fl}_fnw_cor_e`, `f${fl}_fnw_ne`);
    link(`f${fl}_fnw_nw`, `f${fl}_fnw_ne`);

    // Far North-East T-Corridor + 4 Subdivided Rooms
    addNode(`f${fl}_fne_cor_s`, 60.0, fy, -26.75, fl, `${fl}F NE Annex Hall`);
    addNode(`f${fl}_fne_cor_c`, 60.0, fy, -35.25, fl, `${fl}F NE Annex Cross`);
    addNode(`f${fl}_fne_cor_w`, 55.0, fy, -35.25, fl, `${fl}F NE Annex Cross`);
    addNode(`f${fl}_fne_cor_e`, 65.0, fy, -35.25, fl, `${fl}F NE Annex Cross`);
    addNode(`f${fl}_fne_sw`, 54.0, fy, -26.75, fl, `${fl}F NE Room SW`, true);
    addNode(`f${fl}_fne_se`, 66.0, fy, -26.75, fl, `${fl}F NE Room SE`, true);
    addNode(`f${fl}_fne_nw`, 55.0, fy, -43.75, fl, `${fl}F NE Room NW`, true);
    addNode(`f${fl}_fne_ne`, 65.0, fy, -43.75, fl, `${fl}F NE Room NE`, true);

    link(`f${fl}_cor_oe_fn`, `f${fl}_fne_cor_s`);
    link(`f${fl}_fne_cor_s`, `f${fl}_fne_cor_c`);
    link(`f${fl}_fne_cor_c`, `f${fl}_fne_cor_w`);
    link(`f${fl}_fne_cor_c`, `f${fl}_fne_cor_e`);
    link(`f${fl}_fne_cor_s`, `f${fl}_fne_sw`);
    link(`f${fl}_fne_cor_s`, `f${fl}_fne_se`);
    link(`f${fl}_fne_cor_w`, `f${fl}_fne_nw`);
    link(`f${fl}_fne_cor_e`, `f${fl}_fne_ne`);
    link(`f${fl}_fne_nw`, `f${fl}_fne_ne`);
  };

  // Floor 1 NavGraph
  addNode('f1_atr_s', 0, 0, 11.5, 1, 'Central Atrium');
  addNode('f1_atr_c', 0, 0, 5.2, 1, 'Central Atrium');
  addNode('f1_atr_stair_bot', 0, 0, 3.2, 1, 'Central Atrium Stair');
  addNode('f1_atr_n', 0, 0, -11.5, 1, 'Central Atrium');
  addNode('f1_atr_w', -11.5, 0, 0, 1, 'Central Atrium');
  addNode('f1_atr_e', 11.5, 0, 0, 1, 'Central Atrium');

  addNode('f1_cor_nw', -18, 0, -17.5, 1, 'North-West Corridor');
  addNode('f1_cor_n', 0, 0, -17.5, 1, 'North Corridor');
  addNode('f1_cor_ne', 18, 0, -17.5, 1, 'North-East Corridor');
  addNode('f1_cor_sw', -18, 0, 17.5, 1, 'South-West Corridor');
  addNode('f1_cor_s_w', -7.5, 0, 17.5, 1, 'South Corridor West');
  addNode('f1_cor_s', 0, 0, 17.5, 1, 'South Corridor');
  addNode('f1_cor_s_e', 7.5, 0, 17.5, 1, 'South Corridor East');
  addNode('f1_cor_se', 18, 0, 17.5, 1, 'South-East Corridor');
  addNode('f1_cor_w_mid', -18, 0, 0, 1, 'West Corridor');
  addNode('f1_cor_e_mid', 18, 0, 0, 1, 'East Corridor');
  addNode('f1_cor_elev', -25.0, 0, 17.5, 1, '1F Elevator Lobby');
  addNode('f1_cor_w_far', -35.5, 0, 17.5, 1, 'West Wing Hall');
  addNode('f1_cor_w_n', -35.5, 0, -17.5, 1, 'West Wing North');
  addNode('f1_cor_e_far', 35.5, 0, 17.5, 1, 'East Wing Hall');
  addNode('f1_cor_e_n', 35.5, 0, -17.5, 1, 'East Wing North');

  // Outer Corridors F1 (X = ±53, X = ±60)
  addNode('f1_cor_ow_n', -53, 0, -17.5, 1, 'Outer West North');
  addNode('f1_cor_ow_mn', -53, 0, -7.25, 1, 'Outer West Corridor');
  addNode('f1_cor_ow_ms', -53, 0, 7.25, 1, 'Outer West Corridor');
  addNode('f1_cor_ow_s', -53, 0, 17.5, 1, 'Outer West South');
  addNode('f1_cor_ow_fn', -60, 0, -17.5, 1, 'Far West North Hall');
  addNode('f1_cor_ow_fs', -60, 0, 17.5, 1, 'Far West South Hall');

  addNode('f1_cor_oe_n', 53, 0, -17.5, 1, 'Outer East North');
  addNode('f1_cor_oe_mn', 53, 0, -7.25, 1, 'Outer East Corridor');
  addNode('f1_cor_oe_ms', 53, 0, 7.25, 1, 'Outer East Corridor');
  addNode('f1_cor_oe_s', 53, 0, 17.5, 1, 'Outer East South');
  addNode('f1_cor_oe_fn', 60, 0, -17.5, 1, 'Far East North Hall');
  addNode('f1_cor_oe_fs', 60, 0, 17.5, 1, 'Far East South Hall');

  // Rooms on F1
  addNode('f1_gym', -35.5, 0, -35.25, 1, 'Grand Gymnasium', true);
  addNode('f1_caf', 35.5, 0, -35.25, 1, 'Cafeteria', true);
  addNode('f1_court', 0, 0, -24.2, 1, 'Indoor Courtyard', true);
  addNode('f1_court_w', -9.5, 0, -29.5, 1, 'Indoor Courtyard', true);
  addNode('f1_court_e', 9.5, 0, -29.5, 1, 'Indoor Courtyard', true);
  addNode('f1_boiler', -63, 0, -7.25, 1, 'Boiler Storage', true);
  addNode('f1_r101', -63, 0, 7.25, 1, 'Classroom 101', true);
  addNode('f1_infirm', 63, 0, -7.25, 1, "Nurse's Infirmary", true);
  addNode('f1_r102', 63, 0, 7.25, 1, 'Classroom 102', true);
  addNode('f1_locker', -35.5, 0, 35.25, 1, 'Locker Hall', true);
  addNode('f1_rec', -7.5, 0, 35.25, 1, 'Reception', true);
  addNode('f1_rec_n', -7.5, 0, 27.5, 1, 'Reception Desk', true);
  addNode('f1_admin', 7.5, 0, 35.25, 1, 'Admin Office', true);
  addNode('f1_admin_n', 7.5, 0, 27.5, 1, 'Admin Wing', true);
  addNode('f1_foyer', 0, 0, 42.5, 1, 'Main Exit Foyer', true);
  addNode('f1_aud', 35.5, 0, 35.25, 1, 'Auditorium', true);

  addNode('f1_w_stair_entry', -46.8, 0, 17.5, 1, 'West Stairwell Entry');
  addNode('f1_w_stair_bot', -46.8, 0, 12.2, 1, 'West Stairwell');
  addNode('f1_e_stair_entry', 46.8, 0, 17.5, 1, 'East Stairwell Entry');
  addNode('f1_e_stair_bot', 46.8, 0, 12.2, 1, 'East Stairwell');

  // Floor 2 NavGraph
  addNode('f2_atr_n', 0, 5, -11.5, 2, 'Atrium Balcony (2F)');
  addNode('f2_atr_s', 0, 5, 11.5, 2, 'Atrium Balcony (2F)');
  addNode('f2_atr_w', -12.0, 5, 0, 2, 'Atrium Balcony (2F)');
  addNode('f2_atr_e', 12.0, 5, 0, 2, 'Atrium Balcony (2F)');
  addNode('f2_atr_nw', -12.0, 5, -11.5, 2, 'Atrium Balcony (2F)');
  addNode('f2_atr_ne', 12.0, 5, -11.5, 2, 'Atrium Balcony (2F)');
  addNode('f2_atr_sw', -12.0, 5, 11.5, 2, 'Atrium Balcony (2F)');
  addNode('f2_atr_se', 12.0, 5, 11.5, 2, 'Atrium Balcony (2F)');

  addNode('f2_cor_nw', -18, 5, -17.5, 2, '2F North-West Corridor');
  addNode('f2_cor_n', 0, 5, -17.5, 2, '2F North Corridor');
  addNode('f2_cor_ne', 18, 5, -17.5, 2, '2F North-East Corridor');
  addNode('f2_cor_sw', -18, 5, 17.5, 2, '2F South-West Corridor');
  addNode('f2_cor_s_w', -7.5, 5, 17.5, 2, '2F South Corridor West');
  addNode('f2_cor_s', 0, 5, 17.5, 2, '2F South Corridor');
  addNode('f2_cor_s_e', 7.5, 5, 17.5, 2, '2F South Corridor East');
  addNode('f2_cor_se', 18, 5, 17.5, 2, '2F South-East Corridor');
  addNode('f2_cor_w_mid', -18, 5, 0, 2, '2F West Corridor');
  addNode('f2_cor_e_mid', 18, 5, 0, 2, '2F East Corridor');
  addNode('f2_cor_elev', -25.0, 5, 17.5, 2, '2F Elevator Lobby');
  addNode('f2_cor_w_far', -35.5, 5, 17.5, 2, '2F West Wing');
  addNode('f2_cor_e_far', 35.5, 5, 17.5, 2, '2F East Wing');
  addNode('f2_cor_e_n', 35.5, 5, -17.5, 2, '2F Library Hall');

  // Outer Corridors F2
  addNode('f2_cor_ow_n', -53, 5, -17.5, 2, '2F Outer West North');
  addNode('f2_cor_ow_mn', -53, 5, -7.25, 2, '2F Outer West Corridor');
  addNode('f2_cor_ow_ms', -53, 5, 7.25, 2, '2F Outer West Corridor');
  addNode('f2_cor_ow_s', -53, 5, 17.5, 2, '2F Outer West South');
  addNode('f2_cor_ow_fn', -60, 5, -17.5, 2, '2F Far West North');
  addNode('f2_cor_ow_fs', -60, 5, 17.5, 2, '2F Far West South');

  addNode('f2_cor_oe_n', 53, 5, -17.5, 2, '2F Outer East North');
  addNode('f2_cor_oe_mn', 53, 5, -7.25, 2, '2F Outer East Corridor');
  addNode('f2_cor_oe_ms', 53, 5, 7.25, 2, '2F Outer East Corridor');
  addNode('f2_cor_oe_s', 53, 5, 17.5, 2, '2F Outer East South');
  addNode('f2_cor_oe_fn', 60, 5, -17.5, 2, '2F Far East North');
  addNode('f2_cor_oe_fs', 60, 5, 17.5, 2, '2F Far East South');

  // Rooms F2
  addNode('f2_gym_mezz', -18.0, 5, -35.25, 2, 'Gymnasium Mezzanine', true);
  addNode('f2_lib', 35.5, 5, -35.25, 2, 'Main Library', true);
  addNode('f2_fac_work', -63, 5, -7.25, 2, 'Faculty Workroom', true);
  addNode('f2_r203', -63, 5, 7.25, 2, 'Classroom 203', true);
  addNode('f2_counsel', 63, 5, -7.25, 2, 'Counseling Office', true);
  addNode('f2_r204', 63, 5, 7.25, 2, 'Classroom 204', true);
  addNode('f2_bio', -35.5, 5, 35.25, 2, 'Biology Lab', true);
  addNode('f2_r201', -7.5, 5, 35.25, 2, 'Room 201', true);
  addNode('f2_r202', 7.5, 5, 35.25, 2, 'Room 202', true);
  // Subdivided Study Wing (2F)
  addNode('f2_study_cor_n', 35.5, 5, 26.75, 2, '2F Study Wing Hall');
  addNode('f2_study_cor_c', 35.5, 5, 35.25, 2, '2F Study Cross');
  addNode('f2_study_cor_w', 28.25, 5, 35.25, 2, '2F Study Cross');
  addNode('f2_study_cor_e', 42.75, 5, 35.25, 2, '2F Study Cross');
  addNode('f2_r205', 27.5, 5, 26.75, 2, 'Classroom 205', true);
  addNode('f2_r206', 44.0, 5, 26.75, 2, 'Classroom 206', true);
  addNode('f2_sem2a', 28.25, 5, 43.75, 2, 'Seminar 2A', true);
  addNode('f2_sem2b', 42.75, 5, 43.75, 2, 'Seminar 2B', true);

  addNode('f2_atr_stair_top1', 0, 5, -9.4, 2, 'Atrium Stair Top (2F)');
  addNode('f2_w_stair_top1', -46.8, 5, -2.6, 2, 'West Stairwell 2F');
  addNode('f2_w_stair_bot2', -43.1, 5, -2.6, 2, 'West Stairwell 2F');
  addNode('f2_w_landing', -44.9, 5, -8.0, 2, 'West Stairwell Landing 2F');
  addNode('f2_e_stair_top1', 46.8, 5, -2.6, 2, 'East Stairwell 2F');
  addNode('f2_e_stair_bot2', 43.1, 5, -2.6, 2, 'East Stairwell 2F');
  addNode('f2_e_landing', 44.9, 5, -8.0, 2, 'East Stairwell Landing 2F');
  addNode('f2_atr_stair_bot2', 6.3, 5, 9.6, 2, 'Atrium Stair 2F');

  // Floor 3 NavGraph
  addNode('f3_atr_n', 0, 10, -11.5, 3, 'Atrium Balcony (3F)');
  addNode('f3_atr_s', 0, 10, 11.5, 3, 'Atrium Balcony (3F)');
  addNode('f3_atr_w', -12.0, 10, 0, 3, 'Atrium Balcony (3F)');
  addNode('f3_atr_e', 12.0, 10, 0, 3, 'Atrium Balcony (3F)');
  addNode('f3_atr_nw', -12.0, 10, -11.5, 3, 'Atrium Balcony (3F)');
  addNode('f3_atr_ne', 12.0, 10, -11.5, 3, 'Atrium Balcony (3F)');
  addNode('f3_atr_sw', -12.0, 10, 11.5, 3, 'Atrium Balcony (3F)');
  addNode('f3_atr_se', 12.0, 10, 11.5, 3, 'Atrium Balcony (3F)');

  addNode('f3_cor_nw', -18, 10, -17.5, 3, '3F North-West Corridor');
  addNode('f3_cor_n', 0, 10, -17.5, 3, '3F North Corridor');
  addNode('f3_cor_ne', 18, 10, -17.5, 3, '3F North-East Corridor');
  addNode('f3_cor_sw', -18, 10, 17.5, 3, '3F South-West Corridor');
  addNode('f3_cor_s_w', -7.5, 10, 17.5, 3, '3F South Corridor West');
  addNode('f3_cor_s', 0, 10, 17.5, 3, '3F South Corridor');
  addNode('f3_cor_s_e', 7.5, 10, 17.5, 3, '3F South Corridor East');
  addNode('f3_cor_se', 18, 10, 17.5, 3, '3F South-East Corridor');
  addNode('f3_cor_w_mid', -18, 10, 0, 3, '3F West Corridor');
  addNode('f3_cor_e_mid', 18, 10, 0, 3, '3F East Corridor');
  addNode('f3_cor_elev', -25.0, 10, 17.5, 3, '3F Elevator Lobby');
  addNode('f3_cor_w_far', -35.5, 10, 17.5, 3, '3F West Wing');
  addNode('f3_cor_w_n', -35.5, 10, -17.5, 3, '3F Physics Hall');
  addNode('f3_cor_e_far', 35.5, 10, 17.5, 3, '3F East Wing');
  addNode('f3_cor_e_n', 35.5, 10, -17.5, 3, '3F Archive Hall');

  // Outer Corridors F3
  addNode('f3_cor_ow_n', -53, 10, -17.5, 3, '3F Outer West North');
  addNode('f3_cor_ow_mn', -53, 10, -7.25, 3, '3F Outer West Corridor');
  addNode('f3_cor_ow_ms', -53, 10, 7.25, 3, '3F Outer West Corridor');
  addNode('f3_cor_ow_s', -53, 10, 17.5, 3, '3F Outer West South');
  addNode('f3_cor_ow_fn', -60, 10, -17.5, 3, '3F Far West North');
  addNode('f3_cor_ow_fs', -60, 10, 17.5, 3, '3F Far West South');

  addNode('f3_cor_oe_n', 53, 10, -17.5, 3, '3F Outer East North');
  addNode('f3_cor_oe_mn', 53, 10, -7.25, 3, '3F Outer East Corridor');
  addNode('f3_cor_oe_ms', 53, 10, 7.25, 3, '3F Outer East Corridor');
  addNode('f3_cor_oe_s', 53, 10, 17.5, 3, '3F Outer East South');
  addNode('f3_cor_oe_fn', 60, 10, -17.5, 3, '3F Far East North');
  addNode('f3_cor_oe_fs', 60, 10, 17.5, 3, '3F Far East South');

  // Rooms F3
  addNode('f3_phys', -35.5, 10, -35.25, 3, 'Physics Lab 302', true);
  addNode('f3_arch', 35.5, 10, -35.25, 3, "Principal's Archive", true);
  addNode('f3_darkroom', -63, 10, -7.25, 3, 'Chemical Darkroom', true);
  addNode('f3_r305', -63, 10, 7.25, 3, 'Classroom 305', true);
  addNode('f3_security', 63, 10, -7.25, 3, 'Security Control', true);
  addNode('f3_r306', 63, 10, 7.25, 3, 'Classroom 306', true);
  addNode('f3_chem', -35.5, 10, 35.25, 3, 'Chemistry Lab 301', true);
  addNode('f3_art', -7.5, 10, 35.25, 3, 'Art Studio', true);
  addNode('f3_comp', 7.5, 10, 35.25, 3, 'Computer Lab 303', true);
  // Subdivided Lecture Wing (3F)
  addNode('f3_lec_cor_n', 35.5, 10, 26.75, 3, '3F Lecture Wing Hall');
  addNode('f3_lec_cor_c', 35.5, 10, 35.25, 3, '3F Lecture Cross');
  addNode('f3_lec_cor_w', 28.25, 10, 35.25, 3, '3F Lecture Cross');
  addNode('f3_lec_cor_e', 42.75, 10, 35.25, 3, '3F Lecture Cross');
  addNode('f3_r308', 27.5, 10, 26.75, 3, 'Classroom 308', true);
  addNode('f3_r309', 44.0, 10, 26.75, 3, 'Classroom 309', true);
  addNode('f3_lec304a', 28.25, 10, 43.75, 3, 'Lecture Hall 304A', true);
  addNode('f3_lec304b', 42.75, 10, 43.75, 3, 'Lecture Hall 304B', true);

  addNode('f3_w_stair_top', -43.1, 10, 12.2, 3, 'West Stairwell 3F');
  addNode('f3_w_stair_exit', -43.1, 10, 17.5, 3, 'West Stairwell 3F Exit');
  addNode('f3_e_stair_top', 43.1, 10, 12.2, 3, 'East Stairwell 3F');
  addNode('f3_e_stair_exit', 43.1, 10, 17.5, 3, 'East Stairwell 3F Exit');
  addNode('f3_atr_stair_top', 6.3, 10, -9.8, 3, 'Atrium Stair 3F');

  // --- Link Floor 1 ---
  link('f1_atr_c', 'f1_atr_stair_bot');
  link('f1_atr_c', 'f1_atr_s');
  link('f1_atr_c', 'f1_atr_w');
  link('f1_atr_c', 'f1_atr_e');
  link('f1_atr_s', 'f1_cor_s');
  link('f1_atr_n', 'f1_cor_n');
  link('f1_atr_w', 'f1_cor_w_mid');
  link('f1_atr_e', 'f1_cor_e_mid');

  link('f1_cor_nw', 'f1_cor_n');
  link('f1_cor_n', 'f1_cor_ne');
  link('f1_cor_sw', 'f1_cor_s_w');
  link('f1_cor_s_w', 'f1_cor_s');
  link('f1_cor_s', 'f1_cor_s_e');
  link('f1_cor_s_e', 'f1_cor_se');
  link('f1_cor_nw', 'f1_cor_w_mid');
  link('f1_cor_w_mid', 'f1_cor_sw');
  link('f1_cor_ne', 'f1_cor_e_mid');
  link('f1_cor_e_mid', 'f1_cor_se');

  link('f1_cor_sw', 'f1_cor_elev');
  link('f1_cor_elev', 'f1_cor_w_far');
  link('f1_cor_w_n', 'f1_mw_hall_n');
  link('f1_cor_e_n', 'f1_me_hall_n');

  // Outer West/East Corridors F1
  link('f1_cor_w_n', 'f1_cor_ow_n');
  link('f1_cor_ow_n', 'f1_cor_ow_fn');
  link('f1_cor_ow_n', 'f1_cor_ow_mn');
  link('f1_cor_ow_mn', 'f1_cor_ow_ms');
  link('f1_cor_ow_ms', 'f1_cor_ow_s');
  link('f1_cor_w_stair_entry', 'f1_cor_ow_s');
  link('f1_cor_ow_s', 'f1_cor_ow_fs');

  link('f1_cor_e_n', 'f1_cor_oe_n');
  link('f1_cor_oe_n', 'f1_cor_oe_fn');
  link('f1_cor_oe_n', 'f1_cor_oe_mn');
  link('f1_cor_oe_mn', 'f1_cor_oe_ms');
  link('f1_cor_oe_ms', 'f1_cor_oe_s');
  link('f1_cor_e_stair_entry', 'f1_cor_oe_s');
  link('f1_cor_oe_s', 'f1_cor_oe_fs');

  // Build shared wing corridor + room links on Floor 1
  addWingNodesAndLinks(1, 0);

  // Rooms F1
  link('f1_fnw_cor_c', 'f1_gym');
  link('f1_cor_w_n', 'f1_gym');
  link('f1_cor_e_n', 'f1_caf');
  link('f1_caf', 'f1_fne_cor_c');
  link('f1_cor_n', 'f1_court');
  link('f1_court', 'f1_court_w');
  link('f1_court', 'f1_court_e');
  link('f1_cor_ow_mn', 'f1_boiler');
  link('f1_cor_ow_ms', 'f1_r101');
  link('f1_cor_oe_mn', 'f1_infirm');
  link('f1_cor_oe_ms', 'f1_r102');
  link('f1_fsw_cor_c', 'f1_locker');
  link('f1_cor_w_far', 'f1_locker');
  link('f1_cor_s_w', 'f1_rec_n');
  link('f1_rec_n', 'f1_rec');
  link('f1_cor_s_e', 'f1_admin_n');
  link('f1_admin_n', 'f1_admin');
  link('f1_rec_n', 'f1_admin_n');
  link('f1_rec', 'f1_foyer');
  link('f1_admin', 'f1_foyer');
  link('f1_rec', 'f1_admin');
  link('f1_cor_e_far', 'f1_aud');
  link('f1_aud', 'f1_fse_cor_c');
  link('f1_locker', 'f1_cor_s_wa');
  link('f1_cor_s_wa', 'f1_rec');
  link('f1_admin', 'f1_cor_s_ea');
  link('f1_cor_s_ea', 'f1_aud');

  link('f1_cor_w_far', 'f1_w_stair_entry');
  link('f1_w_stair_entry', 'f1_w_stair_bot');
  link('f1_cor_e_far', 'f1_e_stair_entry');
  link('f1_e_stair_entry', 'f1_e_stair_bot');

  // --- Link Floor 2 ---
  link('f2_atr_n', 'f2_atr_nw');
  link('f2_atr_nw', 'f2_atr_w');
  link('f2_atr_w', 'f2_atr_sw');
  link('f2_atr_sw', 'f2_atr_s');
  link('f2_atr_s', 'f2_atr_se');
  link('f2_atr_se', 'f2_atr_e');
  link('f2_atr_e', 'f2_atr_ne');
  link('f2_atr_ne', 'f2_atr_n');
  link('f2_atr_n', 'f2_cor_n');
  link('f2_atr_s', 'f2_cor_s');
  link('f2_atr_w', 'f2_cor_w_mid');
  link('f2_atr_e', 'f2_cor_e_mid');

  link('f2_cor_nw', 'f2_cor_n');
  link('f2_cor_n', 'f2_cor_ne');
  link('f2_cor_sw', 'f2_cor_s_w');
  link('f2_cor_s_w', 'f2_cor_s');
  link('f2_cor_s', 'f2_cor_s_e');
  link('f2_cor_s_e', 'f2_cor_se');
  link('f2_cor_nw', 'f2_cor_w_mid');
  link('f2_cor_w_mid', 'f2_cor_sw');
  link('f2_cor_ne', 'f2_cor_e_mid');
  link('f2_cor_e_mid', 'f2_cor_se');
  link('f2_cor_sw', 'f2_cor_elev');
  link('f2_cor_elev', 'f2_cor_w_far');
  link('f2_cor_ne', 'f2_cor_e_n');

  addWingNodesAndLinks(2, 5);

  link('f2_mw_hall_n', 'f2_cor_ow_n'); // Continuous North corridor at Z=-17.5 bridges North of Gym void!
  link('f2_cor_ow_n', 'f2_cor_ow_fn');
  link('f2_cor_ow_n', 'f2_cor_ow_mn');
  link('f2_cor_ow_mn', 'f2_cor_ow_ms');
  link('f2_cor_ow_ms', 'f2_cor_ow_s');
  link('f2_cor_w_far', 'f2_cor_ow_s');
  link('f2_cor_ow_s', 'f2_cor_ow_fs');

  link('f2_cor_e_n', 'f2_cor_oe_n');
  link('f2_cor_oe_n', 'f2_cor_oe_fn');
  link('f2_cor_oe_n', 'f2_cor_oe_mn');
  link('f2_cor_oe_mn', 'f2_cor_oe_ms');
  link('f2_cor_oe_ms', 'f2_cor_oe_s');
  link('f2_cor_e_far', 'f2_cor_oe_s');
  link('f2_cor_oe_s', 'f2_cor_oe_fs');

  link('f2_cor_nw', 'f2_gym_mezz');
  link('f2_cor_e_n', 'f2_lib');
  link('f2_lib', 'f2_fne_cor_c');
  link('f2_cor_ow_mn', 'f2_fac_work');
  link('f2_cor_ow_ms', 'f2_r203');
  link('f2_cor_oe_mn', 'f2_counsel');
  link('f2_cor_oe_ms', 'f2_r204');
  link('f2_fsw_cor_c', 'f2_bio');
  link('f2_cor_w_far', 'f2_bio');
  link('f2_cor_s_w', 'f2_r201');
  link('f2_cor_s_e', 'f2_r202');
  link('f2_bio', 'f2_cor_s_wa');
  link('f2_cor_s_wa', 'f2_r201');
  link('f2_r202', 'f2_cor_s_ea');
  link('f2_cor_s_ea', 'f2_study_cor_w');
  link('f2_cor_e_far', 'f2_study_cor_n');
  link('f2_study_cor_n', 'f2_study_cor_c');
  link('f2_study_cor_c', 'f2_study_cor_w');
  link('f2_study_cor_c', 'f2_study_cor_e');
  link('f2_study_cor_n', 'f2_r205');
  link('f2_study_cor_n', 'f2_r206');
  link('f2_study_cor_w', 'f2_sem2a');
  link('f2_study_cor_e', 'f2_sem2b');
  link('f2_sem2a', 'f2_sem2b');
  link('f2_study_cor_e', 'f2_fse_cor_c');

  link('f2_w_stair_top1', 'f2_w_landing');
  link('f2_w_stair_bot2', 'f2_w_landing');
  link('f2_w_landing', 'f2_mw_hall_st');
  link('f2_e_stair_top1', 'f2_e_landing');
  link('f2_e_stair_bot2', 'f2_e_landing');
  link('f2_e_landing', 'f2_me_hall_st');

  link('f2_atr_s', 'f2_atr_stair_bot2');
  link('f2_atr_se', 'f2_atr_stair_bot2');

  // --- Link Floor 3 ---
  link('f3_atr_n', 'f3_atr_nw');
  link('f3_atr_nw', 'f3_atr_w');
  link('f3_atr_w', 'f3_atr_sw');
  link('f3_atr_sw', 'f3_atr_s');
  link('f3_atr_s', 'f3_atr_se');
  link('f3_atr_se', 'f3_atr_e');
  link('f3_atr_e', 'f3_atr_ne');
  link('f3_atr_ne', 'f3_atr_n');
  link('f3_atr_n', 'f3_cor_n');
  link('f3_atr_s', 'f3_cor_s');
  link('f3_atr_w', 'f3_cor_w_mid');
  link('f3_atr_e', 'f3_cor_e_mid');

  link('f3_cor_nw', 'f3_cor_n');
  link('f3_cor_n', 'f3_cor_ne');
  link('f3_cor_sw', 'f3_cor_s_w');
  link('f3_cor_s_w', 'f3_cor_s');
  link('f3_cor_s', 'f3_cor_s_e');
  link('f3_cor_s_e', 'f3_cor_se');
  link('f3_cor_nw', 'f3_cor_w_mid');
  link('f3_cor_w_mid', 'f3_cor_sw');
  link('f3_cor_ne', 'f3_cor_e_mid');
  link('f3_cor_e_mid', 'f3_cor_se');
  link('f3_cor_sw', 'f3_cor_elev');
  link('f3_cor_elev', 'f3_cor_w_far');
  link('f3_cor_w_n', 'f3_mw_hall_n');
  link('f3_cor_e_n', 'f3_me_hall_n');

  addWingNodesAndLinks(3, 10);

  link('f3_cor_w_n', 'f3_cor_ow_n');
  link('f3_cor_ow_n', 'f3_cor_ow_fn');
  link('f3_cor_ow_n', 'f3_cor_ow_mn');
  link('f3_cor_ow_mn', 'f3_cor_ow_ms');
  link('f3_cor_ow_ms', 'f3_cor_ow_s');
  link('f3_w_stair_exit', 'f3_cor_ow_s');
  link('f3_cor_ow_s', 'f3_cor_ow_fs');

  link('f3_cor_e_n', 'f3_cor_oe_n');
  link('f3_cor_oe_n', 'f3_cor_oe_fn');
  link('f3_cor_oe_n', 'f3_cor_oe_mn');
  link('f3_cor_oe_mn', 'f3_cor_oe_ms');
  link('f3_cor_oe_ms', 'f3_cor_oe_s');
  link('f3_e_stair_exit', 'f3_cor_oe_s');
  link('f3_cor_oe_s', 'f3_cor_oe_fs');

  link('f3_fnw_cor_c', 'f3_phys');
  link('f3_cor_w_n', 'f3_phys');
  link('f3_cor_e_n', 'f3_arch');
  link('f3_arch', 'f3_fne_cor_c');
  link('f3_cor_ow_mn', 'f3_darkroom');
  link('f3_cor_ow_ms', 'f3_r305');
  link('f3_cor_oe_mn', 'f3_security');
  link('f3_cor_oe_ms', 'f3_r306');
  link('f3_fsw_cor_c', 'f3_chem');
  link('f3_cor_w_far', 'f3_chem');
  link('f3_cor_s_w', 'f3_art');
  link('f3_cor_s_e', 'f3_comp');
  link('f3_chem', 'f3_cor_s_wa');
  link('f3_cor_s_wa', 'f3_art');
  link('f3_comp', 'f3_cor_s_ea');
  link('f3_cor_s_ea', 'f3_lec_cor_w');
  link('f3_cor_e_far', 'f3_lec_cor_n');
  link('f3_lec_cor_n', 'f3_lec_cor_c');
  link('f3_lec_cor_c', 'f3_lec_cor_w');
  link('f3_lec_cor_c', 'f3_lec_cor_e');
  link('f3_lec_cor_n', 'f3_r308');
  link('f3_lec_cor_n', 'f3_r309');
  link('f3_lec_cor_w', 'f3_lec304a');
  link('f3_lec_cor_e', 'f3_lec304b');
  link('f3_lec304a', 'f3_lec304b');
  link('f3_lec_cor_e', 'f3_fse_cor_c');

  link('f3_w_stair_top', 'f3_w_stair_exit');
  link('f3_w_stair_exit', 'f3_cor_w_far');
  link('f3_e_stair_top', 'f3_e_stair_exit');
  link('f3_e_stair_exit', 'f3_cor_e_far');
  link('f3_atr_n', 'f3_atr_stair_top');
  link('f3_atr_ne', 'f3_atr_stair_top');

  // --- Link Floor 2 Stair Mouths ---
  link('f2_atr_stair_top1', 'f2_atr_n');
  link('f2_w_stair_top1', 'f2_w_landing');
  link('f2_w_stair_bot2', 'f2_w_landing');
  link('f2_e_stair_top1', 'f2_e_landing');
  link('f2_e_stair_bot2', 'f2_e_landing');

  // --- Inter-Floor Stair Connections (Snake climbs stairs naturally across all 3 floors!) ---
  link('f1_atr_stair_bot', 'f2_atr_stair_top1');
  link('f2_atr_stair_bot2', 'f3_atr_stair_top');
  link('f1_w_stair_bot', 'f2_w_stair_top1');
  link('f2_w_stair_bot2', 'f3_w_stair_top');
  link('f1_e_stair_bot', 'f2_e_stair_top1');
  link('f2_e_stair_bot2', 'f3_e_stair_top');

  return {
    slabs,
    walls,
    stairs,
    doors,
    lockers,
    keycards,
    navNodes,
    zones,
    colliders,
  };
}
