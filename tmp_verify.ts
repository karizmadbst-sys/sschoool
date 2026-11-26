import fs from 'node:fs';
import * as THREE from 'three';
import { buildSchoolBlueprint } from './src/game/school/schoolLayout';
import { SnakeAIController } from './src/game/snake/snakeAI';
import { GiantSnakeModel } from './src/game/snake/snakeModel';
import { HorrorAudio } from './src/game/audio/horrorAudio';
import { ShadowWatcher } from './src/game/engine/ShadowWatcher';
import { AABBCollider, DoorInteractable, LockerInteractable, ProtectedKeyRoom } from './src/game/types';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

// 1. Confirm floor monsters are completely deleted
assert(!fs.existsSync('./src/game/monsters/floorMonsterAI.ts'), 'floorMonsterAI.ts still exists');
assert(!fs.existsSync('./src/game/monsters/floorMonsterModels.ts'), 'floorMonsterModels.ts still exists');

// 2. Build school blueprint & mock runtime structures
const bp = buildSchoolBlueprint();
const colliders: AABBCollider[] = bp.walls.map((w, i) => ({
  id: `wall_${i}`,
  minX: w.x - w.w / 2,
  maxX: w.x + w.w / 2,
  minY: w.y - w.h / 2,
  maxY: w.y + w.h / 2,
  minZ: w.z - w.d / 2,
  maxZ: w.z + w.d / 2,
  blocksSight: w.blocksSight ?? true,
  active: true,
  tag: 'wall',
}));
for (const s of bp.slabs) {
  colliders.push({
    id: s.id,
    minX: s.x - s.w / 2,
    maxX: s.x + s.w / 2,
    minY: s.y - s.h / 2,
    maxY: s.y + s.h / 2,
    minZ: s.z - s.d / 2,
    maxZ: s.z + s.d / 2,
    blocksSight: true,
    active: true,
    tag: 'floor',
  });
}

const collidersByFloor = new Map<1 | 2 | 3, AABBCollider[]>([
  [1, []],
  [2, []],
  [3, []],
]);
for (const c of colliders) {
  if (c.minY < 4.9 && c.maxY > -0.5) collidersByFloor.get(1)!.push(c);
  if (c.minY < 9.9 && c.maxY > 4.2) collidersByFloor.get(2)!.push(c);
  if (c.maxY > 9.2) collidersByFloor.get(3)!.push(c);
}

const doors: DoorInteractable[] = bp.doors.map((d) => {
  const dc: AABBCollider = {
    id: `door_${d.id}`,
    minX: d.x - d.width / 2,
    maxX: d.x + d.width / 2,
    minY: d.floorY,
    maxY: d.floorY + d.height,
    minZ: d.z - 0.15,
    maxZ: d.z + 0.15,
    blocksSight: true,
    active: false,
    tag: 'door',
  };
  return {
    id: d.id,
    pivot: new THREE.Group(),
    collider: dc,
    center: new THREE.Vector3(d.x, d.floorY + 1.4, d.z),
    isOpen: true,
    isExitDoor: d.isExitDoor,
    openAngle: Math.PI / 2,
    closedAngle: 0,
    currentAngle: Math.PI / 2,
    targetAngle: Math.PI / 2,
    floor: d.floor,
  };
});

const lockers: LockerInteractable[] = bp.lockers.map((l) => ({
  id: l.id,
  hidePos: new THREE.Vector3(l.x, l.floorY, l.z),
  exitPos: new THREE.Vector3(l.x, l.floorY, l.z + 1.2),
  facingYaw: l.yaw,
  floor: l.floor,
  leftDoorPivot: new THREE.Group(),
  rightDoorPivot: new THREE.Group(),
  doorAngle: 0,
  targetDoorAngle: 0,
  collider: {
    id: `lock_${l.id}`,
    minX: l.x - 0.5,
    maxX: l.x + 0.5,
    minY: l.floorY,
    maxY: l.floorY + 2.1,
    minZ: l.z - 0.5,
    maxZ: l.z + 0.5,
    blocksSight: true,
    active: true,
    tag: 'locker',
  },
}));

// Stub materials cleanly for GiantSnakeModel
const dummyMat = new THREE.MeshStandardMaterial();
const mats = {
  snakeBody: dummyMat,
  snakeBelly: dummyMat,
  snakeDarkRidge: dummyMat,
  snakeEye: dummyMat,
  snakeMouthInterior: dummyMat,
  snakeTooth: dummyMat,
  snakeTongue: dummyMat,
} as unknown as Parameters<typeof GiantSnakeModel extends new (m: infer M, ...a: unknown[]) => unknown ? (m: M) => void : never>[0];

const snakeModel = new GiantSnakeModel(mats as any, 'low', true);
const audio = new HorrorAudio();
const snakeAI = new SnakeAIController(
  bp.navNodes,
  colliders,
  collidersByFloor,
  bp.stairs,
  doors,
  snakeModel,
  audio,
  lockers
);

let key1Collected = false;
let key2Collected = false;
let key3Collected = false;

const key1Room: ProtectedKeyRoom = {
  floor: 1,
  roomNodeId: 'f1_gym',
  minX: -50,
  maxX: -21,
  minZ: -50,
  maxZ: -20.5,
  doorPoints: [{ x: -35.5, z: -20.5 }, { x: -21, z: -35.25 }],
  isCollected: () => key1Collected,
};
const key2Room: ProtectedKeyRoom = {
  floor: 2,
  roomNodeId: 'f2_bio',
  minX: -50,
  maxX: -21,
  minZ: 20.5,
  maxZ: 50,
  doorPoints: [{ x: -35.5, z: 20.5 }, { x: -21, z: 35.25 }, { x: -50, z: 35.25 }],
  isCollected: () => key2Collected,
};
const key3Room: ProtectedKeyRoom = {
  floor: 3,
  roomNodeId: 'f3_arch',
  minX: 21,
  maxX: 50,
  minZ: -50,
  maxZ: -20.5,
  doorPoints: [{ x: 35.5, z: -20.5 }, { x: 21, z: -35.25 }, { x: 50, z: -35.25 }],
  isCollected: () => key3Collected,
};
snakeAI.setKeyRoomsProtection([key1Room, key2Room, key3Room]);

// 3. Test Key Protection + Floor Isolation + Reachability of ALL rooms across all 3 floors
assert(snakeAI.testCollidesAt(-35.5, 0, -35.25), 'Key 1 Gym must be blocked on F1 when uncollected');
assert(!snakeAI.testCollidesAt(-35.5, 10, -35.25), 'F3 Physics Lab directly above Gym MUST NOT be blocked');
assert(snakeAI.testCollidesAt(-35.5, 5, 35.25), 'Key 2 Bio Lab must be blocked on F2 when uncollected');
assert(!snakeAI.testCollidesAt(-35.5, 0, 35.25), 'F1 Locker Hall directly below Bio Lab MUST NOT be blocked');
assert(!snakeAI.testCollidesAt(-35.5, 10, 35.25), 'F3 Chem Lab directly above Bio Lab MUST NOT be blocked');
assert(snakeAI.testCollidesAt(35.5, 10, -35.25), 'Key 3 Archive must be blocked on F3 when uncollected');
assert(!snakeAI.testCollidesAt(35.5, 0, -35.25), 'F1 Cafeteria directly below Archive MUST NOT be blocked');
assert(!snakeAI.testCollidesAt(35.5, 5, -35.25), 'F2 Main Library directly below Archive MUST NOT be blocked');

// Doorway buffers must block snake right at door, yet NOT block main corridor at 3.0m
assert(snakeAI.testCollidesAt(-35.5, 0, -20.5), 'Key 1 Gym door point must block snake');
assert(!snakeAI.testCollidesAt(-35.5, 0, -17.5), 'F1 North West main corridor at 3.0m must remain passable');
assert(snakeAI.testCollidesAt(-35.5, 5, 20.5), 'Key 2 Bio Lab door point must block snake');
assert(!snakeAI.testCollidesAt(-35.5, 5, 17.5), 'F2 South West main corridor at 3.0m must remain passable');
assert(snakeAI.testCollidesAt(35.5, 10, -20.5), 'Key 3 Archive door point must block snake');
assert(!snakeAI.testCollidesAt(35.5, 10, -17.5), 'F3 North East main corridor at 3.0m must remain passable');

// Check A* reachability of ALL non-protected rooms across F1, F2, F3
const planFn = (snakeAI as any).planPathToNode.bind(snakeAI) as (id: string, t: number) => boolean;
const allRooms = Array.from(bp.navNodes.values()).filter((n) => n.isRoom);
const protectedIds = new Set(['f1_gym', 'f2_bio', 'f3_arch']);
let f1Count = 0, f2Count = 0, f3Count = 0;
for (const room of allRooms) {
  if (protectedIds.has(room.id)) continue;
  const ok = planFn(room.id, 1);
  assert(ok, `Snake failed to plan A* path to room ${room.id} (Floor ${room.floor})`);
  if (room.floor === 1) f1Count++;
  if (room.floor === 2) f2Count++;
  if (room.floor === 3) f3Count++;
}
// Unlock all keys and confirm previously protected rooms become reachable
key1Collected = true;
key2Collected = true;
key3Collected = true;
for (const pid of protectedIds) {
  assert(planFn(pid, 2), `Collected key room ${pid} should now be reachable`);
}
assert(!snakeAI.testCollidesAt(-35.5, 0, -35.25), 'Key 1 Gym unlocked after collection');
assert(!snakeAI.testCollidesAt(-35.5, 5, 35.25), 'Key 2 Bio Lab unlocked after collection');
assert(!snakeAI.testCollidesAt(35.5, 10, -35.25), 'Key 3 Archive unlocked after collection');

// 4. Physical 3-floor climbing & stair navigation simulation
// Reset key protection & set Tier 3 Final Hunt with player on Floor 3 (Classroom 308) while snake starts on Floor 1
key1Collected = false; key2Collected = false; key3Collected = false;
snakeAI.reset();
snakeAI.setProgressionTier(3);
const playerFarPos = new THREE.Vector3(27.5, 10.0, 26.75); // Floor 3 Classroom 308
const playerEye = new THREE.Vector3(27.5, 11.65, 26.75);
const camFwd = new THREE.Vector3(0, 0, -1);

let t = 0;
let reachedF2 = false;
let reachedF3 = false;
for (let step = 0; step < 650; step++) {
  t += 0.033;
  snakeAI.update(0.033, t, {
    position: playerFarPos,
    eyePos: playerEye,
    speed: 0,
    isHidden: false,
    flashlightOn: true,
    cameraForward: camFwd,
    cameraFovDeg: 72,
  });
  if (snakeAI.position.y >= 4.5) reachedF2 = true;
  if (snakeAI.position.y >= 9.5) reachedF3 = true;
  if (reachedF3 && snakeAI.position.distanceTo(playerFarPos) < 4.0) break;
}
assert(snakeAI.state === 'chase' || snakeAI.state === 'swallow', `Tier 3 snake should be chasing/capturing, got ${snakeAI.state}`);
assert(reachedF2, `Snake failed to climb from Floor 1 to Floor 2 via stairs (max y=${snakeAI.position.y})`);
assert(reachedF3, `Snake failed to climb from Floor 2 to Floor 3 via stairs (y=${snakeAI.position.y})`);

// Now move player down to Floor 1 (Classroom 101) and verify snake descends all the way back to Floor 1!
snakeAI.state = 'chase';
const playerF1 = new THREE.Vector3(-63, 0, 7.25);
const playerEyeF1 = new THREE.Vector3(-63, 1.65, 7.25);
let returnedF1 = false;
for (let step = 0; step < 900; step++) {
  t += 0.033;
  snakeAI.update(0.033, t, {
    position: playerF1,
    eyePos: playerEyeF1,
    speed: 0,
    isHidden: false,
    flashlightOn: true,
    cameraForward: camFwd,
    cameraFovDeg: 72,
  });
  if (snakeAI.position.y <= 0.5) {
    returnedF1 = true;
    break;
  }
}
assert(returnedF1, `Snake failed to descend from Floor 3 back to Floor 1 via stairs (y=${snakeAI.position.y})`);

// 5. Verify ShadowWatcher remains hidden when blackout=0 and distant >=24m during blackout
const watcher = new ShadowWatcher(false);
watcher.update(0.05, 1.0, new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1), false, 0, false);
assert(!watcher.active, 'ShadowWatcher must remain inactive when lights are ON');
watcher.update(0.05, 10.0, new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1), true, 1.0, false);
if (watcher.active) {
  const wd = watcher.root.position.distanceTo(new THREE.Vector3(0, 0, 10));
  assert(wd >= 24, `ShadowWatcher spawned too close: ${wd}m`);
}

console.log(
  `ALL CHECKS PASSED: F1 rooms=${f1Count}, F2 rooms=${f2Count}, F3 rooms=${f3Count} (+3 protected key rooms), climbed F1->F2->F3 and descended F3->F1 via stairs, ShadowWatcher & Key protections verified.`
);
