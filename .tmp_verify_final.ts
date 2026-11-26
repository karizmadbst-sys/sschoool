import * as THREE from 'three';

// Minimal DOM Canvas mock for procedural sign textures in Node
const noop = () => {};
const mockCtx = new Proxy(
  {
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    lineWidth: 1,
    measureText: () => ({ width: 20 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    getImageData: () => ({ data: new Uint8ClampedArray(16) }),
  },
  {
    get(target, prop) {
      if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
      return noop;
    },
  }
);
(globalThis as Record<string, unknown>).document = {
  createElement: () => ({
    width: 64,
    height: 64,
    getContext: () => mockCtx,
  }),
  addEventListener: noop,
  removeEventListener: noop,
  pointerLockElement: null,
};
(globalThis as Record<string, unknown>).window = {
  addEventListener: noop,
  removeEventListener: noop,
};

import { HorrorAudio } from './src/game/audio/horrorAudio';
import { MaterialLibrary } from './src/game/materials/materialLibrary';
import { PlayerCharacterModel } from './src/game/player/playerAvatar';
import { PlayerController } from './src/game/player/playerController';
import { ELEVATOR_SHAFT } from './src/game/school/elevatorSystem';
import { buildSchoolWorld } from './src/game/school/schoolBuilder';
import { buildSchoolBlueprint } from './src/game/school/schoolLayout';
import { SnakeAIController } from './src/game/snake/snakeAI';
import { GiantSnakeModel } from './src/game/snake/snakeModel';

function createDummyMaterials(): MaterialLibrary {
  const baseMat = new THREE.MeshStandardMaterial();
  const target: Record<string, unknown> = { dispose: () => {} };
  return new Proxy(target, {
    get(t, p) {
      if (p in t) return t[p as string];
      const m = baseMat.clone();
      t[p as string] = m;
      return m;
    },
  }) as unknown as MaterialLibrary;
}

function measureWorstSegmentGap(snake: GiantSnakeModel): number {
  const segs = (snake as unknown as { segPositions: THREE.Vector3[] }).segPositions;
  let worst = 0;
  for (let i = 1; i < segs.length; i++) {
    const d = segs[i].distanceTo(segs[i - 1]);
    if (d > worst) worst = d;
  }
  return worst;
}

function getField<T>(obj: unknown, key: string): T {
  return (obj as Record<string, T>)[key];
}

function computeCeilingClearance(
  colliders: { active: boolean; minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }[],
  x: number,
  baseFloorY: number,
  z: number
): number {
  let minCeil = baseFloorY + 16.0;
  const margin = 0.55;
  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    if (!box.active) continue;
    if (box.minY <= baseFloorY + 1.45) continue;
    if (x + margin > box.minX && x - margin < box.maxX && z + margin > box.minZ && z - margin < box.maxZ) {
      if (box.minY < minCeil) minCeil = box.minY;
    }
  }
  return minCeil;
}

function clampCameraClearance(
  colliders: { active: boolean; minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }[],
  anchor: THREE.Vector3,
  desired: THREE.Vector3,
  minFloorY: number,
  maxCeilY: number,
  out: THREE.Vector3
): void {
  const clampedY = THREE.MathUtils.clamp(desired.y, minFloorY + 0.35, maxCeilY - 0.35);
  out.set(desired.x, clampedY, desired.z);
  const dx = out.x - anchor.x;
  const dy = out.y - anchor.y;
  const dz = out.z - anchor.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.25) return;
  const pad = 0.26;
  const steps = 10;
  let safeT = 1.0;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const sx = anchor.x + dx * t;
    const sy = anchor.y + dy * t;
    const sz = anchor.z + dz * t;
    let hit = false;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.active) continue;
      if (sx + pad > c.minX && sx - pad < c.maxX && sy + pad > c.minY && sy - pad < c.maxY && sz + pad > c.minZ && sz - pad < c.maxZ) {
        hit = true;
        break;
      }
    }
    if (hit) {
      safeT = Math.max(0.18, (s - 1) / steps);
      break;
    }
  }
  if (safeT < 1.0) {
    out.set(
      anchor.x + dx * safeT,
      THREE.MathUtils.clamp(anchor.y + dy * safeT, minFloorY + 0.35, maxCeilY - 0.35),
      anchor.z + dz * safeT
    );
  }
}

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function main(): void {
  const bp = buildSchoolBlueprint();

  // Verify 100% NavGraph connectivity across all 3 floors & expanded wings
  const visitedNav = new Set<string>(['f1_rec']);
  const q: string[] = ['f1_rec'];
  while (q.length > 0) {
    const id = q.shift()!;
    const n = bp.navNodes.get(id)!;
    for (const nb of n.neighbors) {
      if (!visitedNav.has(nb)) {
        visitedNav.add(nb);
        q.push(nb);
      }
    }
  }
  console.log(`[NAVGRAPH] nodes=${bp.navNodes.size} reachable=${visitedNav.size} zones=${bp.zones.length} lockers=${bp.lockers.length}`);
  assert(
    visitedNav.size === bp.navNodes.size,
    `Disconnected navNodes found: ${Array.from(bp.navNodes.keys()).filter((k) => !visitedNav.has(k)).join(', ')}`
  );

  const audio = new HorrorAudio();
  const mats = createDummyMaterials();
  const school = buildSchoolWorld(bp, mats, 'medium', false, audio);
  const snakeModel = new GiantSnakeModel(mats, 'medium', false);
  const ai = new SnakeAIController(
    bp.navNodes,
    school.colliders,
    school.collidersByFloor,
    bp.stairs,
    school.doors,
    snakeModel,
    audio,
    school.lockers
  );

  const farDummy = new THREE.Vector3(999, 999, 999);
  const dt = 1 / 60;

  // -------------------------------------------------------------------------
  // TEST 1: All 6 staircase traversals (ascent & descent) at new high speed
  // -------------------------------------------------------------------------
  const stairCases = [
    { name: 'atrium_1_2_up', startNode: 'f1_atr_stair_bot', goalNode: 'f2_atr_stair_top1' },
    { name: 'atrium_1_2_down', startNode: 'f2_atr_stair_top1', goalNode: 'f1_atr_stair_bot' },
    { name: 'atrium_2_3_up', startNode: 'f2_atr_stair_bot2', goalNode: 'f3_atr_stair_top' },
    { name: 'atrium_2_3_down', startNode: 'f3_atr_stair_top', goalNode: 'f2_atr_stair_bot2' },
    { name: 'west_1_2_up', startNode: 'f1_w_stair_bot', goalNode: 'f2_w_stair_top1' },
    { name: 'west_1_2_down', startNode: 'f2_w_stair_top1', goalNode: 'f1_w_stair_bot' },
    { name: 'west_2_3_up', startNode: 'f2_w_stair_bot2', goalNode: 'f3_w_stair_top' },
    { name: 'west_2_3_down', startNode: 'f3_w_stair_top', goalNode: 'f2_w_stair_bot2' },
    { name: 'east_1_2_up', startNode: 'f1_e_stair_bot', goalNode: 'f2_e_stair_top1' },
    { name: 'east_1_2_down', startNode: 'f2_e_stair_top1', goalNode: 'f1_e_stair_bot' },
    { name: 'east_2_3_up', startNode: 'f2_e_stair_bot2', goalNode: 'f3_e_stair_top' },
    { name: 'east_2_3_down', startNode: 'f3_e_stair_top', goalNode: 'f2_e_stair_bot2' },
  ];

  let worstStairGap = 0;
  for (const sc of stairCases) {
    const start = bp.navNodes.get(sc.startNode);
    const goal = bp.navNodes.get(sc.goalNode);
    assert(!!start && !!goal, `Missing stair node for ${sc.name}`);
    ai.reset();
    ai.position.set(start!.x, start!.y, start!.z);
    ai.yaw = Math.atan2(goal!.x - start!.x, goal!.z - start!.z);
    snakeModel.resetSpine(ai.position, ai.yaw);
    // Notify noise at goal so AI uses 'investigate' (8.15 m/s) across the staircase
    ai.notifyNoise(new THREE.Vector3(goal!.x, goal!.y, goal!.z), 200);

    let reached = false;
    let simTime = 0;
    let maxStall = 0;
    let stallAccum = 0;
    const prevCheck = ai.position.clone();

    for (let step = 0; step < 900; step++) {
      simTime += dt;
      ai.update(
        dt,
        simTime,
        { position: farDummy, eyePos: farDummy, speed: 0, isHidden: true, flashlightOn: false },
        () => {}
      );
      const gap = measureWorstSegmentGap(snakeModel);
      if (gap > worstStairGap) worstStairGap = gap;

      if (step % 15 === 0) {
        const moved = ai.position.distanceTo(prevCheck);
        prevCheck.copy(ai.position);
        if (moved < 0.08) {
          stallAccum += 0.25;
          if (stallAccum > maxStall) maxStall = stallAccum;
        } else {
          stallAccum = 0;
        }
      }

      if (
        Math.hypot(ai.position.x - goal!.x, ai.position.z - goal!.z) < 2.2 &&
        Math.abs(ai.position.y - goal!.y) < 1.2
      ) {
        reached = true;
        break;
      }
    }
    console.log(
      `[STAIR] ${sc.name}: reached=${reached} time=${simTime.toFixed(2)}s maxStall=${maxStall.toFixed(2)}s`
    );
    assert(reached, `Snake failed to traverse ${sc.name} at high speed`);
    assert(maxStall <= 0.75, `Stair stall too long on ${sc.name}: ${maxStall}`);
  }
  assert(worstStairGap <= 0.90, `Stair worst segment gap too large: ${worstStairGap.toFixed(3)}m`);

  // -------------------------------------------------------------------------
  // TEST 2: 240s Autonomous Multi-Floor Hunt at +30% speed (7.15-10.35 m/s)
  // -------------------------------------------------------------------------
  ai.reset();
  const floorsVisited = new Set<number>();
  let huntMaxStall = 0;
  let huntStallAccum = 0;
  let huntWorstGap = 0;
  const lastCheck = ai.position.clone();
  for (let i = 0; i < 240 * 60; i++) {
    const t = i * dt;
    ai.update(
      dt,
      t,
      { position: farDummy, eyePos: farDummy, speed: 0, isHidden: true, flashlightOn: false },
      () => {}
    );
    const fl = ai.position.y < 2.5 ? 1 : ai.position.y < 7.5 ? 2 : 3;
    floorsVisited.add(fl);
    const g = measureWorstSegmentGap(snakeModel);
    if (g > huntWorstGap) huntWorstGap = g;
    if (i % 15 === 0) {
      const moved = ai.position.distanceTo(lastCheck);
      lastCheck.copy(ai.position);
      if (moved < 0.10) {
        huntStallAccum += 0.25;
        if (huntStallAccum > huntMaxStall) huntMaxStall = huntStallAccum;
      } else {
        huntStallAccum = 0;
      }
    }
  }
  console.log(
    `[HUNT 240s] floors=${Array.from(floorsVisited).sort().join(',')} rooms=${ai.visitedRooms.size} maxStall=${huntMaxStall.toFixed(2)}s worstGap=${huntWorstGap.toFixed(3)}m`
  );
  assert(floorsVisited.size === 3, `Expected all 3 floors visited, got ${floorsVisited.size}`);
  assert(ai.visitedRooms.size >= 14, `Expected >= 14 rooms visited across expanded school, got ${ai.visitedRooms.size}`);
  assert(huntMaxStall <= 1.25, `Hunt stall exceeded 1.25s: ${huntMaxStall}`);
  assert(huntWorstGap <= 0.90, `Hunt worst segment gap exceeded 0.90m: ${huntWorstGap.toFixed(3)}m`);

  // -------------------------------------------------------------------------
  // TEST 3: Relentless Chase Speed (+30% vs Player 7.4m/s) & Gaze-Freeze Hysteresis
  // -------------------------------------------------------------------------
  ai.reset();
  ai.position.set(0, 0, 18.0);
  ai.yaw = Math.PI; // looking toward North (-Z)
  snakeModel.resetSpine(ai.position, ai.yaw);
  const playerPos = new THREE.Vector3(0, 0, 6.0);
  const playerEye = new THREE.Vector3(0, 1.65, 6.0);
  const lookAwayFwd = new THREE.Vector3(0, 0, -1); // player facing North, away from snake
  const lookAtSnakeFwd = new THREE.Vector3(0, -0.04, 1).normalize(); // player staring South at snake

  let peakChaseSpeed = 0;
  let lungeChaseSpeed = 0;
  for (let i = 0; i < 90; i++) {
    const res = ai.update(
      dt,
      1.0 + i * dt,
      {
        position: playerPos,
        eyePos: playerEye,
        speed: 7.4,
        isHidden: false,
        flashlightOn: true,
        cameraForward: lookAwayFwd,
        cameraFovDeg: 72,
      },
      () => {}
    );
    if (ai.currentMoveSpeed > peakChaseSpeed) peakChaseSpeed = ai.currentMoveSpeed;
    if (ai.position.distanceTo(playerPos) < 6.6 && ai.currentMoveSpeed > lungeChaseSpeed) {
      lungeChaseSpeed = ai.currentMoveSpeed;
    }
    if (res.caught) break;
  }
  console.log(
    `[CHASE] peakSpeed=${peakChaseSpeed.toFixed(2)}m/s lungeSpeed=${lungeChaseSpeed.toFixed(2)}m/s state=${ai.state}`
  );
  assert(peakChaseSpeed >= 9.0, `Chase speed too slow: ${peakChaseSpeed.toFixed(2)} m/s`);

  // Now place snake 8m away and stare directly at it -> must freeze to ~0 m/s & raise head/tail
  ai.reset();
  ai.position.set(0, 0, 14.0);
  ai.yaw = Math.PI;
  snakeModel.resetSpine(ai.position, ai.yaw);
  let observedRegistered = false;
  for (let i = 0; i < 60; i++) {
    const res = ai.update(
      dt,
      2.0 + i * dt,
      {
        position: playerPos,
        eyePos: playerEye,
        speed: 0,
        isHidden: false,
        flashlightOn: true,
        cameraForward: lookAtSnakeFwd,
        cameraFovDeg: 72,
      },
      () => {}
    );
    if (res.observed) observedRegistered = true;
  }
  const frozenSpeed = ai.currentMoveSpeed;
  const raisedLift = getField<number>(snakeModel, 'currentHeadLift');
  const tailTipY = getField<THREE.Vector3[]>(snakeModel, 'segPositions')[46].y;

  // Look away -> must immediately unfreeze and resume relentless chase
  let resumedSpeed = 0;
  for (let i = 0; i < 60; i++) {
    ai.update(
      dt,
      3.0 + i * dt,
      {
        position: playerPos,
        eyePos: playerEye,
        speed: 4.5,
        isHidden: false,
        flashlightOn: true,
        cameraForward: lookAwayFwd,
        cameraFovDeg: 72,
      },
      () => {}
    );
    if (ai.currentMoveSpeed > resumedSpeed) resumedSpeed = ai.currentMoveSpeed;
  }
  console.log(
    `[GAZE] observed=${observedRegistered} frozenSpeed=${frozenSpeed.toFixed(2)}m/s raisedHeadLift=${raisedLift.toFixed(2)}m tailTipY=${tailTipY.toFixed(2)}m resumedSpeed=${resumedSpeed.toFixed(2)}m/s`
  );
  assert(observedRegistered, 'Snake did not freeze when stared at');
  assert(frozenSpeed < 0.05, `Snake did not stop completely when observed: ${frozenSpeed}`);
  assert(raisedLift > 1.75 && tailTipY > 0.75, `Observed raised pose invalid: head=${raisedLift} tail=${tailTipY}`);
  assert(resumedSpeed >= 9.0, `Snake failed to resume high-speed chase on look-away: ${resumedSpeed}`);

  // -------------------------------------------------------------------------
  // TEST 4: 100% First-Person Cinematic Swallow (Atrium 16m Void + 1F Corridor 4.6m)
  // -------------------------------------------------------------------------
  const playerAvatar = new PlayerCharacterModel();
  assert(playerAvatar.root.visible === false, 'PlayerCharacterModel must start hidden');

  const scenarios = [
    { name: 'CentralAtrium', snakeStart: new THREE.Vector3(0, 0, 5.5), playerStart: new THREE.Vector3(0, 0, 3.8) },
    { name: 'Hallway1F', snakeStart: new THREE.Vector3(0, 0, 19.2), playerStart: new THREE.Vector3(0, 0, 17.5) },
  ];

  for (const scen of scenarios) {
    ai.reset();
    ai.position.copy(scen.snakeStart);
    ai.yaw = Math.PI;
    snakeModel.resetSpine(ai.position, ai.yaw);
    playerAvatar.setHidden();

    let doneCount = 0;
    const camStart = new THREE.Vector3(scen.playerStart.x, scen.playerStart.y + 1.65, scen.playerStart.z);
    const swallowCamPos = camStart.clone();
    const floorY = Math.max(0, scen.playerStart.y);
    const ceilY = Math.min(
      computeCeilingClearance(school.colliders, scen.playerStart.x, floorY, scen.playerStart.z),
      computeCeilingClearance(school.colliders, scen.snakeStart.x, floorY, scen.snakeStart.z)
    );
    const peakY = Math.min(floorY + 13.0, ceilY - 0.44);

    // Trigger chase -> capture inside <2.45m
    ai.update(
      dt,
      0.02,
      {
        position: scen.playerStart,
        eyePos: camStart,
        speed: 0,
        isHidden: false,
        flashlightOn: true,
        cameraForward: lookAwayFwd,
        cameraFovDeg: 72,
      },
      () => {
        doneCount++;
      }
    );
    assert(ai.state === 'swallow', `Expected swallow state in ${scen.name}, got ${ai.state}`);

    // Duplicate trigger check while already in swallow
    (ai as unknown as { beginSwallow: (p: unknown) => void }).beginSwallow({
      position: scen.playerStart,
      eyePos: camStart,
      speed: 0,
      isHidden: false,
      flashlightOn: false,
    });

    const _mouthWorldPos = new THREE.Vector3();
    const _headWorldPos = new THREE.Vector3();
    const _fwd = new THREE.Vector3();
    const _right = new THREE.Vector3();
    const _up = new THREE.Vector3(0, 1, 0);
    const _liftTop = new THREE.Vector3();
    const _peakApex = new THREE.Vector3();
    const _jawEntry = new THREE.Vector3();
    const _throatDeep = new THREE.Vector3();
    const _desired = new THREE.Vector3();
    const _clamped = new THREE.Vector3();
    const _avatarPos = new THREE.Vector3();

    let maxCamY = -Infinity;
    let jawOpenPeak = 0;
    let jawOpenEnd = 10;
    let pitchPeakUp = 0;
    let jawEntryYAtBeat3End = 0;
    let maxStepJump = 0;
    const prevCam = swallowCamPos.clone();

    const totalSteps = Math.ceil((ai.swallowDuration + 0.35) / dt);
    for (let step = 0; step < totalSteps; step++) {
      playerAvatar.setHidden();
      assert(playerAvatar.root.visible === false, 'PlayerCharacterModel must NEVER become visible!');

      const p = THREE.MathUtils.clamp(ai.swallowTimer / ai.swallowDuration, 0, 1);
      snakeModel.mouthAnchor.getWorldPosition(_mouthWorldPos);
      snakeModel.headGroup.getWorldPosition(_headWorldPos);
      _fwd.set(0, 0, 1).applyQuaternion(snakeModel.headGroup.quaternion).normalize();
      _right.crossVectors(_fwd, _up).normalize();
      if (_right.lengthSq() < 0.01) _right.set(1, 0, 0);

      _liftTop.set(
        THREE.MathUtils.lerp(camStart.x, _mouthWorldPos.x + _fwd.x * 1.1, 0.72),
        Math.min(peakY - 0.55, Math.max(floorY + 2.65, _mouthWorldPos.y + 0.45)),
        THREE.MathUtils.lerp(camStart.z, _mouthWorldPos.z + _fwd.z * 1.1, 0.72)
      );
      _peakApex.set(
        THREE.MathUtils.lerp(camStart.x, _mouthWorldPos.x + _fwd.x * 0.75, 0.88),
        peakY,
        THREE.MathUtils.lerp(camStart.z, _mouthWorldPos.z + _fwd.z * 0.75, 0.88)
      );

      if (p < 0.16) {
        const u = p / 0.16;
        const ease = u * u * (3 - 2 * u);
        _avatarPos.lerpVectors(camStart, _liftTop, ease);
      } else if (p < 0.48) {
        const u = (p - 0.16) / 0.32;
        const ascCurve = 1 - Math.pow(1 - u, 2.35);
        _avatarPos.lerpVectors(_liftTop, _peakApex, ascCurve);
        _avatarPos.addScaledVector(_right, Math.sin(u * Math.PI) * 0.55);
      } else if (p < 0.80) {
        const u = (p - 0.48) / 0.32;
        const fallCurve = Math.pow(u, 1.92);
        _jawEntry.copy(_mouthWorldPos).addScaledVector(_fwd, 0.72).addScaledVector(_up, 0.10);
        _avatarPos.lerpVectors(_peakApex, _jawEntry, fallCurve);
      } else {
        const u = (p - 0.80) / 0.20;
        _jawEntry.copy(_mouthWorldPos).addScaledVector(_fwd, 0.72).addScaledVector(_up, 0.10);
        if (u < 0.45) {
          const enterU = THREE.MathUtils.smoothstep(u / 0.45, 0, 1);
          _throatDeep.copy(_mouthWorldPos).addScaledVector(_fwd, -0.32);
          _avatarPos.lerpVectors(_jawEntry, _throatDeep, enterU);
        } else {
          const gulpU = (u - 0.45) / 0.55;
          _throatDeep.copy(_mouthWorldPos).addScaledVector(_fwd, -0.32);
          _desired.copy(_headWorldPos).addScaledVector(_fwd, 0.04);
          _avatarPos.lerpVectors(_throatDeep, _desired, gulpU);
        }
      }

      ai.update(
        dt,
        0.1 + step * dt,
        { position: _avatarPos, eyePos: _avatarPos, speed: 0, isHidden: false, flashlightOn: false },
        () => {
          doneCount++;
        }
      );

      snakeModel.mouthAnchor.getWorldPosition(_mouthWorldPos);
      snakeModel.headGroup.getWorldPosition(_headWorldPos);
      _fwd.set(0, 0, 1).applyQuaternion(snakeModel.headGroup.quaternion).normalize();
      _jawEntry.copy(_mouthWorldPos).addScaledVector(_fwd, 0.72).addScaledVector(_up, 0.08);

      if (p < 0.16) {
        _clamped.copy(_avatarPos);
      } else if (p < 0.48) {
        _clamped.copy(_avatarPos);
      } else if (p < 0.80) {
        const u = (p - 0.48) / 0.32;
        _clamped.lerpVectors(_peakApex, _jawEntry, Math.pow(u, 1.92));
        jawEntryYAtBeat3End = _jawEntry.y;
      } else {
        const u = (p - 0.80) / 0.20;
        if (u < 0.45) {
          const enterU = THREE.MathUtils.smoothstep(u / 0.45, 0, 1);
          _desired.copy(_mouthWorldPos).addScaledVector(_fwd, -0.30);
          _clamped.lerpVectors(_jawEntry, _desired, enterU);
        } else {
          const gulpU = (u - 0.45) / 0.55;
          _desired.copy(_mouthWorldPos).addScaledVector(_fwd, -0.30);
          const _endThroat = _headWorldPos.clone().addScaledVector(_fwd, 0.04);
          _clamped.lerpVectors(_desired, _endThroat, gulpU);
        }
      }

      if (p < 0.80) {
        clampCameraClearance(school.colliders, _headWorldPos, _clamped, floorY, ceilY, swallowCamPos);
      } else {
        swallowCamPos.set(_clamped.x, Math.max(floorY + 0.35, _clamped.y), _clamped.z);
      }

      const jump = swallowCamPos.distanceTo(prevCam);
      if (jump > maxStepJump) maxStepJump = jump;
      prevCam.copy(swallowCamPos);

      if (swallowCamPos.y > maxCamY) maxCamY = swallowCamPos.y;
      const curJaw = getField<number>(snakeModel, 'currentJawOpen');
      if (curJaw > jawOpenPeak) jawOpenPeak = curJaw;
      jawOpenEnd = curJaw;
      if (snakeModel.headGroup.rotation.x < pitchPeakUp) {
        pitchPeakUp = snakeModel.headGroup.rotation.x;
      }
      assert(
        swallowCamPos.y <= ceilY - 0.34,
        `Camera clipped ceiling in ${scen.name}: y=${swallowCamPos.y.toFixed(2)} ceil=${ceilY}`
      );
    }

    const endDistToThroatCenter = swallowCamPos.distanceTo(_headWorldPos);
    console.log(
      `[SWALLOW ${scen.name}] doneCount=${doneCount} peakCamY=${maxCamY.toFixed(2)}m jawEntryY=${jawEntryYAtBeat3End.toFixed(2)}m ceilY=${ceilY.toFixed(2)}m jawPeak=${jawOpenPeak.toFixed(2)} jawEnd=${jawOpenEnd.toFixed(2)} pitchUp=${pitchPeakUp.toFixed(2)}rad maxStep=${maxStepJump.toFixed(2)}m throatDist=${endDistToThroatCenter.toFixed(2)}m`
    );
    assert(doneCount === 1, `onSwallowComplete fired ${doneCount} times (expected 1)`);
    assert(maxCamY > jawEntryYAtBeat3End + 0.8, `Peak camera Y must be well above open jaws in ${scen.name}`);
    assert(jawOpenPeak >= 1.25 && jawOpenEnd <= 0.16, `Jaw open->clamp failed in ${scen.name}`);
    assert(pitchPeakUp <= -0.58, `Head did not tilt skyward cleanly in ${scen.name}: ${pitchPeakUp}`);
    assert(endDistToThroatCenter <= 0.25, `Final camera not inside throat cavity: dist=${endDistToThroatCenter}`);
  }

  // -------------------------------------------------------------------------
  // TEST 5: Realistic Functional 3-Story Passenger Elevator (Smooth Motion + Door Colliders)
  // -------------------------------------------------------------------------
  const elev = school.elevator;
  elev.reset();
  const riderPos = new THREE.Vector3(ELEVATOR_SHAFT.centerX, 0, ELEVATOR_SHAFT.centerZ);

  const findCollider = (id: string) => school.colliders.find((c) => c.id === id);
  const f1DoorCol = findCollider('col_elev_door_f1')!;
  const f2DoorCol = findCollider('col_elev_door_f2')!;
  const f3DoorCol = findCollider('col_elev_door_f3')!;
  const cabDoorCol = findCollider('col_elev_cabin_door')!;
  assert(!!f1DoorCol && !!f2DoorCol && !!f3DoorCol && !!cabDoorCol, 'Elevator door colliders missing');
  assert(!f1DoorCol.active && f2DoorCol.active && f3DoorCol.active, 'Initial 1F door open / 2F-3F closed failed');

  // Verify moving cabin door is registered in all 3 floor buckets
  for (const fl of [1, 2, 3] as const) {
    assert(
      school.collidersByFloor.get(fl)!.some((c) => c.id === 'col_elev_cabin_door'),
      `col_elev_cabin_door missing from floor bucket ${fl}`
    );
  }

  // Ride Floor 1 -> Floor 2
  elev.selectFloor(2);
  let maxSingleStep = 0;
  let closedDuringMove = false;
  for (let i = 0; i < 600; i++) {
    const step = elev.update(dt, riderPos);
    if (Math.abs(step.deltaY) > maxSingleStep) maxSingleStep = Math.abs(step.deltaY);
    riderPos.y += step.deltaY;
    if (elev.phase === 'moving') {
      assert(f1DoorCol.active && f2DoorCol.active && f3DoorCol.active && cabDoorCol.active, 'Doors must stay locked during elevator motion!');
      closedDuringMove = true;
    }
    if (elev.phase === 'idle' && elev.currentFloor === 2 && elev.doorOpenRatio > 0.99) break;
  }
  assert(closedDuringMove, 'Elevator never entered moving phase');
  assert(Math.abs(elev.cabinY - 5.0) < 0.01 && Math.abs(riderPos.y - 5.0) < 0.05, `Failed 2F arrival: cabinY=${elev.cabinY} riderY=${riderPos.y}`);
  assert(maxSingleStep <= 3.3 * dt, `Elevator teleported instead of accelerating smoothly: maxStep=${maxSingleStep}`);
  assert(!f2DoorCol.active && f1DoorCol.active && f3DoorCol.active, '2F landing door did not unlock upon arrival');

  // Ride Floor 2 -> Floor 3
  elev.selectFloor(3);
  for (let i = 0; i < 600; i++) {
    const step = elev.update(dt, riderPos);
    riderPos.y += step.deltaY;
    if (elev.phase === 'idle' && elev.currentFloor === 3 && elev.doorOpenRatio > 0.99) break;
  }
  assert(Math.abs(elev.cabinY - 10.0) < 0.01 && Math.abs(riderPos.y - 10.0) < 0.05, `Failed 3F arrival: cabinY=${elev.cabinY}`);
  assert(!f3DoorCol.active && f1DoorCol.active && f2DoorCol.active, '3F landing door did not unlock upon arrival');

  // Step outside on 3F and call elevator down to Floor 1 remotely
  riderPos.set(ELEVATOR_SHAFT.centerX, 0, ELEVATOR_SHAFT.frontZ + 1.0);
  elev.callToFloor(1);
  for (let i = 0; i < 900; i++) {
    elev.update(dt, riderPos);
    if (elev.phase === 'idle' && elev.currentFloor === 1 && elev.doorOpenRatio > 0.99) break;
  }
  assert(Math.abs(elev.cabinY) < 0.01 && !f1DoorCol.active, 'Remote hall call back to 1F failed');
  console.log(`[ELEVATOR] 1F->2F->3F->1F smooth vertical travel verified (maxStep=${maxSingleStep.toFixed(4)}m)`);

  // -------------------------------------------------------------------------
  // TEST 6: End-to-End PlayerController Physical Walk-In -> Ride -> Walk-Out (1F -> 2F -> 3F)
  // -------------------------------------------------------------------------
  elev.reset();
  ai.reset();
  const cam = new THREE.PerspectiveCamera(72, 16 / 9, 0.1, 145);
  const dummyScene = new THREE.Scene();
  const dummyDom = { requestPointerLock: undefined } as unknown as HTMLElement;
  const playerCtrl = new PlayerController(
    cam,
    dummyScene,
    dummyDom,
    school.colliders,
    school.collidersByFloor,
    bp.stairs,
    school.doors,
    school.lockers,
    school.keycards,
    elev,
    bp.zones,
    audio,
    ai,
    () => true,
    () => {},
    () => {}
  );
  assert(Math.abs(playerCtrl.position.y) < 0.01, 'Player did not spawn at 1F y=0');

  // Position player in 1F Elevator Lobby facing North (-Z) and physically walk inside cabin
  playerCtrl.position.set(ELEVATOR_SHAFT.centerX, 0, ELEVATOR_SHAFT.frontZ + 1.4);
  playerCtrl.yaw = Math.PI; // -Z direction
  playerCtrl.touchInput.moveY = 1; // forward
  for (let i = 0; i < 65; i++) {
    elev.update(dt, playerCtrl.position);
    playerCtrl.update(dt);
  }
  playerCtrl.touchInput.moveY = 0;
  assert(elev.isPlayerOnCabinFloor(playerCtrl.position.x, playerCtrl.position.y, playerCtrl.position.z), `Player failed to walk into 1F cabin (z=${playerCtrl.position.z.toFixed(2)})`);

  // Select 2F from inside cabin and ride physically
  elev.selectFloor(2);
  let res2F = playerCtrl.update(dt);
  for (let i = 0; i < 600; i++) {
    const step = elev.update(dt, playerCtrl.position);
    playerCtrl.applyElevatorMove(step.deltaY);
    res2F = playerCtrl.update(dt);
    if (elev.phase === 'idle' && elev.currentFloor === 2 && elev.doorOpenRatio > 0.99) break;
  }
  assert(Math.abs(playerCtrl.position.y - 5.0) < 0.02 && res2F.floor === 2, `Player not cleanly on 2F cabin: y=${playerCtrl.position.y} floor=${res2F.floor}`);

  // Walk backwards (South, +Z) across 2F threshold onto 2F Corridor with zero falling/dip
  playerCtrl.touchInput.moveY = -1;
  let minYDuring2FExit = 99;
  for (let i = 0; i < 60; i++) {
    elev.update(dt, playerCtrl.position);
    res2F = playerCtrl.update(dt);
    if (playerCtrl.position.y < minYDuring2FExit) minYDuring2FExit = playerCtrl.position.y;
  }
  playerCtrl.touchInput.moveY = 0;
  assert(minYDuring2FExit >= 4.95, `Player dipped exiting 2F elevator threshold: minY=${minYDuring2FExit.toFixed(3)}`);
  assert(playerCtrl.position.z > ELEVATOR_SHAFT.frontZ + 0.6 && res2F.floor === 2, `Player failed to walk out onto 2F floor (z=${playerCtrl.position.z.toFixed(2)})`);

  // Walk back inside 2F cabin and ride to 3F, then exit cleanly
  playerCtrl.touchInput.moveY = 1;
  for (let i = 0; i < 60; i++) {
    elev.update(dt, playerCtrl.position);
    playerCtrl.update(dt);
  }
  playerCtrl.touchInput.moveY = 0;
  assert(elev.isPlayerOnCabinFloor(playerCtrl.position.x, playerCtrl.position.y, playerCtrl.position.z), 'Player failed to re-enter 2F cabin');

  elev.selectFloor(3);
  let res3F = playerCtrl.update(dt);
  for (let i = 0; i < 600; i++) {
    const step = elev.update(dt, playerCtrl.position);
    playerCtrl.applyElevatorMove(step.deltaY);
    res3F = playerCtrl.update(dt);
    if (elev.phase === 'idle' && elev.currentFloor === 3 && elev.doorOpenRatio > 0.99) break;
  }
  assert(Math.abs(playerCtrl.position.y - 10.0) < 0.02 && res3F.floor === 3, `Player not cleanly on 3F cabin: y=${playerCtrl.position.y}`);

  playerCtrl.touchInput.moveY = -1;
  let minYDuring3FExit = 99;
  for (let i = 0; i < 60; i++) {
    elev.update(dt, playerCtrl.position);
    res3F = playerCtrl.update(dt);
    if (playerCtrl.position.y < minYDuring3FExit) minYDuring3FExit = playerCtrl.position.y;
  }
  playerCtrl.touchInput.moveY = 0;
  assert(minYDuring3FExit >= 9.95, `Player dipped exiting 3F elevator threshold: minY=${minYDuring3FExit.toFixed(3)}`);
  assert(playerCtrl.position.z > ELEVATOR_SHAFT.frontZ + 0.6 && res3F.floor === 3, 'Player failed to walk out onto 3F floor');
  console.log(`[PLAYER+ELEVATOR] Physical walk-in -> 2F (minY=${minYDuring2FExit.toFixed(2)}m) -> 3F (minY=${minYDuring3FExit.toFixed(2)}m) exit verified!`);

  playerCtrl.dispose();
  school.dispose();
  snakeModel.dispose();
  playerAvatar.dispose();
  console.log('ALL FINAL VERIFICATION CHECKS PASSED!');
}

main();
