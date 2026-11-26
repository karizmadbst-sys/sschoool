import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MaterialLibrary } from '../materials/materialLibrary';
import { GraphicsQuality } from '../types';

const SEGMENT_COUNT = 47;
const SEGMENT_SPACING = 0.54;
const HISTORY_STEP = 0.1;
const MAX_HISTORY = 440; // Covers ~44m > 25.4m extended body length with fine curve fidelity

const _tmpForward = new THREE.Vector3();
const _tmpSide = new THREE.Vector3();
const _tmpUp = new THREE.Vector3(0, 1, 0);
const _sampleAhead = new THREE.Vector3();
const _sampleBehind = new THREE.Vector3();
const _targetSegPos = new THREE.Vector3();
const _neckSocket = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _spikeDummy = new THREE.Object3D();
const _flankDummy = new THREE.Object3D();
const _segRotMat = new THREE.Matrix4();
const _segQuat = new THREE.Quaternion();
const _partOffset = new THREE.Vector3();
const _partQuat = new THREE.Quaternion();
const _toLookEye = new THREE.Vector3();
const _bakeMat = new THREE.Matrix4();
const _bakeQuat = new THREE.Quaternion();
const _bakePos = new THREE.Vector3();
const _bakeEuler = new THREE.Euler();
const _bakeScale = new THREE.Vector3();

const _bakeUnitY = new THREE.Vector3(0, 1, 0);
const _bakeDir = new THREE.Vector3();
const _salivaUpper = new THREE.Vector3();
const _salivaLower = new THREE.Vector3();
const _salivaMid = new THREE.Vector3();
const _salivaDir = new THREE.Vector3();
const _salivaQuat = new THREE.Quaternion();
const _jawMat = new THREE.Matrix4();
const _cinForward = new THREE.Vector3();
const _cinBack = new THREE.Vector3();
const _cinSide = new THREE.Vector3();
const _cinAnchor = new THREE.Vector3();

export interface SnakeCinematicPose {
  headPos: THREE.Vector3;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  jawOpen: number;
  eyeEmissive: number;
  mouthEmissive: number;
  gumsEmissive: number;
  mawLightIntensity: number;
  elapsed: number;
  coilCenter: THREE.Vector3;
  coilRadius: number;
  neckPulsePhase: number;
  gulpWaveT: number;
  showSaliva: boolean;
}

function bakeTransformed(
  geo: THREE.BufferGeometry,
  px = 0,
  py = 0,
  pz = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1
): THREE.BufferGeometry {
  _bakePos.set(px, py, pz);
  _bakeQuat.setFromEuler(_bakeEuler.set(rx, ry, rz));
  _bakeScale.set(sx, sy, sz);
  _bakeMat.compose(_bakePos, _bakeQuat, _bakeScale);
  geo.applyMatrix4(_bakeMat);
  return geo;
}

/** Orients a +Y spike geometry cleanly to exact world-local direction (dx, dy, dz) at (px, py, pz). */
function bakeDirected(
  geo: THREE.BufferGeometry,
  px: number,
  py: number,
  pz: number,
  dx: number,
  dy: number,
  dz: number
): THREE.BufferGeometry {
  _bakePos.set(px, py, pz);
  _bakeDir.set(dx, dy, dz).normalize();
  _bakeQuat.setFromUnitVectors(_bakeUnitY, _bakeDir);
  _bakeScale.set(1, 1, 1);
  _bakeMat.compose(_bakePos, _bakeQuat, _bakeScale);
  geo.applyMatrix4(_bakeMat);
  return geo;
}

/**
 * Computes smooth Gouraud vertex normals on indexed geometry BEFORE un-indexing for mergeGeometries.
 * Averages normals across the u=0 / u=1 radial seam so scale/belly wraps seamlessly, and optionally
 * computes PBR tangent vectors while indexed before converting to non-indexed.
 */
function finalizeCustomGeo(
  geo: THREE.BufferGeometry,
  radialStride = 0,
  withTangents = false
): THREE.BufferGeometry {
  geo.computeVertexNormals();
  if (radialStride > 1) {
    const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
    const count = normAttr.count;
    for (let base = 0; base + radialStride - 1 < count; base += radialStride) {
      const i0 = base;
      const i1 = base + radialStride - 1;
      const nx = normAttr.getX(i0) + normAttr.getX(i1);
      const ny = normAttr.getY(i0) + normAttr.getY(i1);
      const nz = normAttr.getZ(i0) + normAttr.getZ(i1);
      const len = Math.hypot(nx, ny, nz) || 1;
      normAttr.setXYZ(i0, nx / len, ny / len, nz / len);
      normAttr.setXYZ(i1, nx / len, ny / len, nz / len);
    }
    normAttr.needsUpdate = true;
  }
  if (withTangents && geo.index && geo.getAttribute('uv')) {
    geo.computeTangents();
  }
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed !== geo) geo.dispose();
  return nonIndexed;
}

/** Ensures standard indexed primitives match tangent/non-indexed layout before merging. */
function finalizeStandardGeo(geo: THREE.BufferGeometry, withTangents = false): THREE.BufferGeometry {
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  if (withTangents && geo.index && geo.getAttribute('uv')) {
    geo.computeTangents();
  }
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed !== geo) geo.dispose();
  return nonIndexed;
}

/**
 * Slender, fluted razor horn / whip spine tapering sharply to a fine needle tip.
 * Curves along -Z (+side) as it rises along +Y.
 */
function makeCurvedSpikeGeo(
  baseRadius: number,
  length: number,
  curveBack: number,
  curveSide = 0,
  radialSegs = 6,
  lengthSegs = 5,
  withTangents = false
): THREE.BufferGeometry {
  const rings = lengthSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < rings; i++) {
    const t = i / lengthSegs;
    const r = Math.max(0.001, baseRadius * Math.pow(1 - t, 1.05) * (1 - t * 0.12));
    const y = t * length;
    const zCurve = -curveBack * t * t;
    const xCurve = curveSide * t * t;

    for (let j = 0; j <= radialSegs; j++) {
      const a = (j / radialSegs) * Math.PI * 2;
      const flute = 1 + 0.10 * Math.cos(a * 3);
      const rx = Math.cos(a) * r * 0.84 * flute;
      const rz = Math.sin(a) * r * 1.18 * flute;
      positions.push(xCurve + rx, y, zCurve + rz);
      uvs.push(j / radialSegs, t);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeCustomGeo(geo, radialSegs + 1, withTangents);
}

/**
 * Sleek, swept-back razor scythe-blade spine matching the slender sharp dorsal crest.
 */
function makeCurvedScytheSpineGeo(
  width: number,
  height: number,
  baseLen: number,
  sweepBack: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-baseLen * 0.42, 0);
  shape.lineTo(baseLen * 0.44, 0);
  shape.quadraticCurveTo(baseLen * 0.04, height * 0.54, -sweepBack, height);
  shape.quadraticCurveTo(-baseLen * 0.36, height * 0.42, -baseLen * 0.42, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: width * 0.28,
    bevelThickness: width * 0.28,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed !== geo) geo.dispose();

  nonIndexed.computeBoundingBox();
  const bb = nonIndexed.boundingBox!;
  const posAttr = nonIndexed.getAttribute('position') as THREE.BufferAttribute;
  const uvAttr = nonIndexed.getAttribute('uv') as THREE.BufferAttribute;
  const zSpan = Math.max(1e-4, bb.max.z - bb.min.z);
  const ySpan = Math.max(1e-4, bb.max.y - bb.min.y);
  for (let i = 0; i < posAttr.count; i++) {
    const u = (posAttr.getZ(i) - bb.min.z) / zSpan;
    const v = (posAttr.getY(i) - bb.min.y) / ySpan;
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;

  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

/**
 * Exact reference-faithful sharp angular serpent-leviathan skull (watertight front & occiput):
 * fierce narrow wedge snout, flared swept cheekbones, overhanging angular brow armor, and sculpted orbits.
 */
function makeSculptedCraniumGeo(highDetail: boolean): THREE.BufferGeometry {
  const stations = [
    { z: -0.96, halfW: 0.002, topY: 0.02, cheekY: 0.0, botY: -0.02, brow: 0.0 },
    { z: -0.70, halfW: 0.54, topY: 0.46, cheekY: 0.08, botY: -0.22, brow: 0.03 },
    { z: -0.26, halfW: 0.64, topY: 0.54, cheekY: 0.12, botY: -0.14, brow: 0.10 },
    { z: 0.16, halfW: 0.58, topY: 0.49, cheekY: 0.10, botY: -0.05, brow: 0.16 },
    { z: 0.54, halfW: 0.44, topY: 0.42, cheekY: 0.08, botY: -0.02, brow: 0.18 },
    { z: 0.88, halfW: 0.29, topY: 0.28, cheekY: 0.04, botY: -0.03, brow: 0.06 },
    { z: 1.18, halfW: 0.16, topY: 0.14, cheekY: 0.01, botY: -0.04, brow: 0.0 },
    { z: 1.34, halfW: 0.002, topY: 0.01, cheekY: 0.0, botY: -0.01, brow: 0.0 },
  ];

  const radialSegs = highDetail ? 20 : 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const vCoord = 0.04 + (i / (stations.length - 1)) * 0.92;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const sx = Math.sin(theta);
      const cy = Math.cos(theta);

      let x = sx * st.halfW;
      let y: number;
      if (cy >= 0) {
        const dome = Math.pow(cy, 0.72);
        const browBulge = Math.exp(-Math.pow((Math.abs(sx) - 0.66) * 3.5, 2)) * st.brow;
        const nasalKeel = Math.exp(-Math.pow(sx * 4.8, 2)) * 0.075;
        y = THREE.MathUtils.lerp(st.cheekY, st.topY, dome) + browBulge + nasalKeel;
      } else {
        const arch = Math.pow(-cy, 0.82);
        const labialLip = Math.exp(-Math.pow((Math.abs(sx) - 0.88) * 5.2, 2)) * 0.032;
        const palateConcave = Math.exp(-Math.pow(sx * 2.0, 2)) * 0.11;
        y =
          THREE.MathUtils.lerp(st.cheekY, st.botY, arch) -
          labialLip * (i >= 2 && i <= 6 ? 1 : 0) +
          palateConcave * (i >= 2 && i <= 5 ? 1 : 0);
      }

      // Sculpted orbital pocket beneath heavy overhanging brow ridge for protruding crimson eye
      if (i === 3 || i === 4 || i === 5) {
        const socketWeight = Math.exp(-Math.pow((Math.abs(sx) - 0.86) * 4.0, 2));
        const stationWeight = i === 4 ? 1.0 : i === 5 ? 0.55 : 0.7;
        if (cy > -0.15 && cy < 0.42) {
          x *= 1 - socketWeight * 0.24 * stationWeight;
        }
      }

      positions.push(x, y, st.z);
      uvs.push(u, vCoord);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeCustomGeo(geo, stride, true);
}

/**
 * Watertight narrow V-tapered armored lower mandible with keeled jagged chin.
 */
function makeSculptedLowerJawGeo(highDetail: boolean): THREE.BufferGeometry {
  const stations = [
    { z: -0.26, halfW: 0.002, topY: -0.02, botY: -0.04 },
    { z: -0.08, halfW: 0.42, topY: 0.04, botY: -0.22 },
    { z: 0.28, halfW: 0.35, topY: 0.03, botY: -0.22 },
    { z: 0.70, halfW: 0.25, topY: 0.01, botY: -0.19 },
    { z: 1.06, halfW: 0.14, topY: 0.0, botY: -0.13 },
    { z: 1.28, halfW: 0.002, topY: -0.01, botY: -0.03 },
  ];
  const radialSegs = highDetail ? 14 : 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const vCoord = 0.04 + (i / (stations.length - 1)) * 0.92;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const sx = Math.sin(theta);
      const cy = Math.cos(theta);
      const x = sx * st.halfW;
      let y: number;
      if (cy >= 0) {
        const trough = Math.exp(-Math.pow(sx * 2.1, 2)) * 0.07;
        y = THREE.MathUtils.lerp(0, st.topY, cy) - trough;
      } else {
        const keel = Math.exp(-Math.pow(sx * 3.8, 2)) * 0.055;
        y = THREE.MathUtils.lerp(0, st.botY, Math.pow(-cy, 0.76)) - keel;
      }
      positions.push(x, y, st.z);
      uvs.push(u, vCoord);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeCustomGeo(geo, stride, true);
}

/**
 * Full-width vaulted upper oral palate + inner cheek wall sealing cleanly against the upper tooth arcade
 * from the snout tip (z=1.24) back into the pharynx (z=-0.34). Zero hollow skull gaps when viewed up close.
 */
function makeUpperOralCavityGeo(highDetail: boolean): THREE.BufferGeometry {
  const stations = [
    { z: -0.34, halfW: 0.42, edgeY: -0.07, roofY: 0.14 },
    { z: -0.02, halfW: 0.44, edgeY: -0.04, roofY: 0.16 },
    { z: 0.34, halfW: 0.38, edgeY: -0.03, roofY: 0.14 },
    { z: 0.68, halfW: 0.29, edgeY: -0.02, roofY: 0.11 },
    { z: 0.98, halfW: 0.19, edgeY: -0.02, roofY: 0.07 },
    { z: 1.22, halfW: 0.08, edgeY: -0.025, roofY: 0.025 },
    { z: 1.29, halfW: 0.003, edgeY: -0.015, roofY: -0.005 },
  ];
  const arcSegs = highDetail ? 14 : 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const vCoord = i / (stations.length - 1);
    for (let j = 0; j <= arcSegs; j++) {
      const u = j / arcSegs;
      const theta = u * Math.PI; // 0 (+X rim) -> PI/2 (roof) -> PI (-X rim)
      const x = Math.cos(theta) * st.halfW;
      const dome = Math.sin(theta);
      // Slight central median palatal ridge + ribbed muscular arch
      const ridge = Math.exp(-Math.pow((u - 0.5) * 7.0, 2)) * 0.018;
      const y = THREE.MathUtils.lerp(st.edgeY, st.roofY, Math.pow(dome, 0.72)) - ridge;
      positions.push(x, y, st.z);
      uvs.push(u, vCoord);
    }
  }

  const stride = arcSegs + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < arcSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeCustomGeo(geo, 0, false);
}

/**
 * Full-width solid fleshy oral floor lining the inside of the lower mandible beneath the tongue.
 */
function makeLowerOralFloorGeo(highDetail: boolean): THREE.BufferGeometry {
  const stations = [
    { z: -0.22, halfW: 0.36, edgeY: 0.02, floorY: -0.08 },
    { z: 0.12, halfW: 0.34, edgeY: 0.015, floorY: -0.085 },
    { z: 0.48, halfW: 0.27, edgeY: 0.01, floorY: -0.075 },
    { z: 0.82, halfW: 0.19, edgeY: 0.005, floorY: -0.055 },
    { z: 1.10, halfW: 0.10, edgeY: -0.005, floorY: -0.035 },
    { z: 1.22, halfW: 0.003, edgeY: -0.012, floorY: -0.022 },
  ];
  const arcSegs = highDetail ? 12 : 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const vCoord = i / (stations.length - 1);
    for (let j = 0; j <= arcSegs; j++) {
      const u = j / arcSegs;
      const theta = u * Math.PI;
      const x = Math.cos(theta) * st.halfW;
      const basin = Math.sin(theta);
      const y = THREE.MathUtils.lerp(st.edgeY, st.floorY, Math.pow(basin, 0.78));
      positions.push(x, y, st.z);
      uvs.push(u, vCoord);
    }
  }

  const stride = arcSegs + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < arcSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeCustomGeo(geo, 0, false);
}

/**
 * Deep, open-fronted, back-sealed muscular pharynx & esophagus tunnel extending into neck Segment 0.
 * Never blocks the throat with a front cap and seals completely at the rear so swallowing cameras never clip outside.
 */
function makeGulletTunnelGeo(
  zStart: number,
  zEnd: number,
  rxStart: number,
  ryStart: number,
  rxEnd: number,
  ryEnd: number,
  yStart: number,
  yEnd: number,
  closeBack: boolean,
  highDetail: boolean
): THREE.BufferGeometry {
  const lenSegs = highDetail ? 10 : 7;
  const radSegs = highDetail ? 16 : 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= lenSegs; i++) {
    const t = i / lenSegs;
    const z = THREE.MathUtils.lerp(zStart, zEnd, t);
    const cy = THREE.MathUtils.lerp(yStart, yEnd, t * t * 0.8 + t * 0.2);
    // Subtle ribbed muscular peristaltic rings along inner wall
    const fold = i > 0 && i < lenSegs ? Math.sin(t * Math.PI * 6) * 0.018 : 0;
    const endSeal = closeBack && i === lenSegs ? 0.002 : 1.0;
    const rx = (THREE.MathUtils.lerp(rxStart, rxEnd, t) + fold) * endSeal;
    const ry = (THREE.MathUtils.lerp(ryStart, ryEnd, t) + fold) * endSeal;

    for (let j = 0; j <= radSegs; j++) {
      const u = j / radSegs;
      const a = u * Math.PI * 2;
      positions.push(Math.cos(a) * rx, cy + Math.sin(a) * ry, z);
      uvs.push(u, t);
    }
  }

  const stride = radSegs + 1;
  for (let i = 0; i < lenSegs; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeCustomGeo(geo, stride, false);
}

/**
 * Muscular keeled obsidian serpent torso segment with closed socketed ends (-0.90..+0.90).
 */
function makeArmoredTorsoGeo(highDetail: boolean): THREE.BufferGeometry {
  const zStations = [
    { z: -0.90, scale: 0.08 },
    { z: -0.74, scale: 0.80 },
    { z: -0.38, scale: 0.97 },
    { z: 0.02, scale: 1.03 },
    { z: 0.40, scale: 0.98 },
    { z: 0.74, scale: 0.82 },
    { z: 0.90, scale: 0.08 },
  ];
  const radialSegs = highDetail ? 16 : 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < zStations.length; i++) {
    const st = zStations[i];
    const vCoord = i / (zStations.length - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const sx = Math.sin(theta);
      const cy = Math.cos(theta);

      // Strong lateral muscular ribs & peaked dorsal spine crest
      const flankFlare = 1.0 + 0.14 * Math.exp(-Math.pow((cy + 0.08) * 2.4, 2));
      const x = sx * 1.02 * flankFlare * st.scale;
      let y: number;
      if (cy >= 0) {
        const crest = Math.exp(-Math.pow(sx * 4.4, 2)) * 0.15;
        y = (Math.pow(cy, 0.82) * 0.90 + crest) * st.scale;
      } else {
        y = -Math.pow(-cy, 0.56) * 0.58 * st.scale;
      }
      positions.push(x, y, st.z);
      uvs.push(u, vCoord);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < zStations.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

/**
 * Broad, overlapping segmented transverse ventral armor plate wrapping the lower chest and belly
 * proud of the dorsal shell, exactly matching the dark armored belly plates in the reference image.
 */
function makeBellyArmorPlateGeo(highDetail: boolean): THREE.BufferGeometry {
  const zStations = [
    { z: -0.74, scale: 0.86, yLift: 0.0 },
    { z: -0.02, scale: 1.045, yLift: -0.015 },
    { z: 0.72, scale: 0.90, yLift: 0.0 },
  ];
  const arcSegs = highDetail ? 12 : 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < zStations.length; i++) {
    const st = zStations[i];
    const vCoord = i / (zStations.length - 1);
    for (let j = 0; j <= arcSegs; j++) {
      const u = j / arcSegs;
      const theta = THREE.MathUtils.lerp(Math.PI * 0.44, Math.PI * 1.56, u);
      const sx = Math.sin(theta);
      const cy = Math.cos(theta);

      const centerFactor = 1 - Math.min(1, Math.abs(sx));
      const forwardCurve = centerFactor * 0.14;

      const x = sx * 1.06 * st.scale;
      const y = (cy >= 0 ? cy * 0.62 : -Math.pow(-cy, 0.56) * 0.63) * st.scale + st.yLift;
      const z = st.z + forwardCurve;

      positions.push(x, y, z);
      uvs.push(u, vCoord);
    }
  }

  const stride = arcSegs + 1;
  for (let i = 0; i < zStations.length - 1; i++) {
    for (let j = 0; j < arcSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

const HEAD_SCALE = 1.66;

export class GiantSnakeModel {
  public readonly root = new THREE.Group();
  public readonly headGroup = new THREE.Group();
  public readonly mouthAnchor = new THREE.Object3D();
  public readonly gulletAnchor = new THREE.Object3D();
  public readonly skullCenterAnchor = new THREE.Object3D();
  private readonly neckAnchor = new THREE.Object3D();

  private jawGroup = new THREE.Group();
  private tongueGroup = new THREE.Group();
  private cheekWebL: THREE.Mesh;
  private cheekWebR: THREE.Mesh;
  private jawThroatBridge: THREE.Mesh;
  private salivaStrands: Array<{
    mesh: THREE.Mesh;
    upperAnchor: THREE.Vector3;
    lowerLocalAnchor: THREE.Vector3;
    maxJawStretch: number;
  }> = [];
  private eyeMat: THREE.MeshStandardMaterial;
  private mouthMat: THREE.MeshStandardMaterial;
  private gumsMat: THREE.MeshPhysicalMaterial;
  private mawLight: THREE.PointLight | null = null;

  private dorsalInst: THREE.InstancedMesh;
  private bellyInst: THREE.InstancedMesh;
  private dorsalSpikeInst: THREE.InstancedMesh;
  private flankSpikeInst: THREE.InstancedMesh;

  private dorsalSpikeCount: number;
  private flankSpikeSegs: number;
  private lodDistance: number;
  private headShadowMeshes: THREE.Mesh[] = [];

  private segmentRadii: number[] = [];
  private segPositions: THREE.Vector3[] = [];
  private segInitDone = false;
  private disposables: THREE.BufferGeometry[] = [];

  // Equidistant ground-contact spline breadcrumbs (never polluted by headLift)
  private spineHistory: THREE.Vector3[] = [];
  private liveHeadBase = new THREE.Vector3();
  private slitherPhase = 0;
  private breathPhase = 0;
  private smoothedSpeed = 0;
  private prevYaw = 0;
  private smoothedYawRate = 0;
  private smoothedBank = 0;
  private currentHeadLift = 0.88;
  private currentJawOpen = 0.08;
  private currentSlopePitch = 0;
  private observeBlend = 0;
  private trackedHeadPitch = 0;
  private trackedHeadYawOff = 0;
  private lodAccum = 0;

  constructor(mats: MaterialLibrary, quality: GraphicsQuality, isSoftwareGl: boolean) {
    this.eyeMat = mats.snakeEye;
    this.mouthMat = mats.snakeMouth;
    this.gumsMat = mats.snakeGums;

    const highDetail = quality === 'high';
    const medOrHigh = quality !== 'low';
    const castHeadShadow = highDetail && !isSoftwareGl;
    this.lodDistance = quality === 'high' ? 75 : quality === 'medium' ? 62 : 48;
    this.dorsalSpikeCount = SEGMENT_COUNT - 2;
    this.flankSpikeSegs = quality === 'high' ? 27 : quality === 'medium' ? 22 : 17;

    const track = <T extends THREE.BufferGeometry>(g: T): T => {
      this.disposables.push(g);
      return g;
    };

    const mergeAndAdd = (
      target: THREE.Group,
      geos: THREE.BufferGeometry[],
      mat: THREE.Material,
      castShadow: boolean,
      toggleShadowOnQuality = false
    ) => {
      if (geos.length === 0) return;
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) return;
      track(merged);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      if (toggleShadowOnQuality) {
        this.headShadowMeshes.push(mesh);
      }
      target.add(mesh);
    };

    const spikeRadial = highDetail ? 7 : 5;
    const spikeLenSegs = highDetail ? 5 : 4;

    // -------------------------------------------------------------------------
    // 1. COMPLETE WATERTIGHT SERPENT HEAD, SCULPTED ORBITS, NOSTRILS & SEALED ORAL CAVITY
    // -------------------------------------------------------------------------
    const headBodyGeos: THREE.BufferGeometry[] = [];
    const headSpikeGeos: THREE.BufferGeometry[] = [];
    const headFangGeos: THREE.BufferGeometry[] = [];
    const headMouthGeos: THREE.BufferGeometry[] = [];
    const headEyeGeos: THREE.BufferGeometry[] = [];
    const headGumsGeos: THREE.BufferGeometry[] = [];
    const headThroatDarkGeos: THREE.BufferGeometry[] = [];

    // Watertight sculpted viper-leviathan skull with tangent vectors
    headBodyGeos.push(makeSculptedCraniumGeo(medOrHigh));

    // Swept nasal bridge armor plates, flared cheekbone shields, and peri-orbital scaly eyelids
    for (const sign of [-1, 1]) {
      headBodyGeos.push(
        bakeTransformed(
          makeCurvedSpikeGeo(0.068, 0.54, 0.04, 0, 6, 3, true),
          sign * 0.13,
          0.25,
          0.62,
          Math.PI / 2 - 0.20,
          sign * 0.12,
          0
        ),
        bakeTransformed(
          makeCurvedSpikeGeo(0.14, 0.72, 0.05, 0, 6, 3, true),
          sign * 0.44,
          0.12,
          0.24,
          -Math.PI / 2 + 0.10,
          sign * -0.18,
          0
        ),
        // Dark scaly eyelid collar framing each protruding eye socket cleanly
        bakeTransformed(
          finalizeStandardGeo(new THREE.TorusGeometry(0.112, 0.026, 6, 12), true),
          sign * 0.34,
          0.172,
          0.65,
          0.08,
          sign * (Math.PI * 0.5 - 0.42),
          0,
          1.22,
          0.66,
          1.0
        )
      );

      // Slit Nostril & Sensory Heat Pit crevices on snout
      headThroatDarkGeos.push(
        bakeTransformed(
          finalizeStandardGeo(new THREE.SphereGeometry(0.022, 6, 5), false),
          sign * 0.082,
          0.086,
          1.15,
          0.22,
          sign * 0.25,
          0,
          0.55,
          0.75,
          1.45
        ),
        bakeTransformed(
          finalizeStandardGeo(new THREE.SphereGeometry(0.025, 6, 5), false),
          sign * 0.152,
          0.040,
          0.98,
          0.1,
          sign * 0.35,
          0,
          0.62,
          0.72,
          1.15
        )
      );
    }

    // Closed-end muscular occipital throat dome blending seamlessly into Segment 0
    headBodyGeos.push(
      bakeTransformed(
        finalizeStandardGeo(new THREE.SphereGeometry(0.51, highDetail ? 14 : 9, 9), true),
        0,
        -0.11,
        -0.38,
        0.16,
        0,
        0,
        1.04,
        0.86,
        1.32
      )
    );

    // Dense Jagged Central Snout-to-Crown Scythe Crest (10 swept blades)
    const crestSpecs: Array<[number, number, number, number, number, number]> = [
      [0.12, 1.08, 0.022, 0.18, 0.12, -0.78],
      [0.19, 0.90, 0.026, 0.25, 0.16, -0.84],
      [0.26, 0.72, 0.030, 0.34, 0.20, -0.88],
      [0.34, 0.52, 0.034, 0.44, 0.25, -0.92],
      [0.42, 0.32, 0.038, 0.56, 0.30, -0.96],
      [0.48, 0.10, 0.042, 0.68, 0.35, -1.00],
      [0.52, -0.12, 0.044, 0.80, 0.40, -1.04],
      [0.53, -0.34, 0.044, 0.88, 0.42, -1.08],
      [0.50, -0.54, 0.042, 0.84, 0.40, -1.12],
      [0.46, -0.72, 0.038, 0.72, 0.34, -1.16],
    ];
    for (const [cy, cz, bw, bh, sweep, pitch] of crestSpecs) {
      headSpikeGeos.push(
        bakeTransformed(makeCurvedScytheSpineGeo(bw, bh, bw * 4.0, sweep), 0, cy, cz, pitch, 0, 0)
      );
    }

    // Symmetrical Overhanging Brow Horns, Blazing Protruding Eyes, Crown Halo, Snout Barbels & Fangs
    for (const sign of [-1, 1]) {
      // Three razor brow-ridge horns arching above & back over each glowing red eye
      headSpikeGeos.push(
        bakeDirected(
          makeCurvedSpikeGeo(0.036, 0.46, 0.08, 0, spikeRadial, spikeLenSegs),
          sign * 0.21,
          0.28,
          0.74,
          sign * 0.22,
          0.42,
          -0.88
        ),
        bakeDirected(
          makeCurvedSpikeGeo(0.042, 0.64, 0.12, 0, spikeRadial, spikeLenSegs),
          sign * 0.28,
          0.32,
          0.54,
          sign * 0.30,
          0.46,
          -0.84
        ),
        bakeDirected(
          makeCurvedSpikeGeo(0.044, 0.78, 0.14, 0, spikeRadial, spikeLenSegs),
          sign * 0.36,
          0.35,
          0.34,
          sign * 0.38,
          0.48,
          -0.80
        )
      );

      // Protruding glowing blood-crimson almond eye clearly visible from front, 3/4, side & close-up
      const eyeSphere = finalizeStandardGeo(
        new THREE.SphereGeometry(0.106, highDetail ? 16 : 10, highDetail ? 12 : 8),
        false
      );
      eyeSphere.rotateY(-Math.PI * 0.5);
      headEyeGeos.push(
        bakeTransformed(
          eyeSphere,
          sign * 0.352,
          0.166,
          0.65,
          0.04,
          sign * 0.40,
          sign * -0.18,
          0.95,
          0.56,
          1.22
        )
      );

      // Dense Multi-Tiered Crown & Temporal Spine Halo
      const crownHorns: Array<[number, number, number, number, number, number, number, number, number]> = [
        [0.11, 0.44, 0.34, 0.030, 0.76, 0.14, sign * 0.14, 0.76, -0.64],
        [0.19, 0.45, 0.16, 0.036, 1.06, 0.18, sign * 0.24, 0.72, -0.66],
        [0.28, 0.43, -0.02, 0.042, 1.36, 0.24, sign * 0.36, 0.64, -0.68],
        [0.37, 0.39, -0.18, 0.046, 1.56, 0.28, sign * 0.48, 0.52, -0.70],
        [0.45, 0.32, -0.32, 0.044, 1.48, 0.26, sign * 0.60, 0.38, -0.70],
        [0.50, 0.22, -0.40, 0.038, 1.24, 0.22, sign * 0.72, 0.22, -0.66],
        [0.52, 0.10, -0.44, 0.032, 0.96, 0.18, sign * 0.78, 0.06, -0.62],
      ];
      for (const [hx, hy, hz, rad, len, curve, dx, dy, dz] of crownHorns) {
        headSpikeGeos.push(
          bakeDirected(
            makeCurvedSpikeGeo(rad, len, curve, 0, spikeRadial, spikeLenSegs),
            sign * hx,
            hy,
            hz,
            dx,
            dy,
            dz
          )
        );
      }

      // SIGNATURE LONG WHIP-SHARP FORWARD/OUTWARD SNOUT & MAXILLA SPINES
      const snoutBarbels: Array<[number, number, number, number, number, number, number, number]> = [
        [0.24, 0.04, 0.88, 0.022, 1.26, sign * 0.76, -0.14, 0.62],
        [0.33, 0.02, 0.66, 0.028, 1.72, sign * 0.84, -0.18, 0.48],
        [0.42, 0.00, 0.42, 0.026, 1.44, sign * 0.88, -0.22, 0.24],
      ];
      for (const [bx, by, bz, rad, len, dx, dy, dz] of snoutBarbels) {
        headSpikeGeos.push(
          bakeDirected(
            makeCurvedSpikeGeo(rad, len, 0.10, 0, spikeRadial, spikeLenSegs),
            sign * bx,
            by,
            bz,
            dx,
            dy,
            dz
          )
        );
      }

      // Lower Cheek & Jaw-Corner Spines
      const cheekQuills: Array<[number, number, number, number, number, number, number, number]> = [
        [0.46, 0.06, 0.20, 0.028, 0.96, sign * 0.86, -0.08, -0.48],
        [0.52, 0.00, 0.00, 0.032, 1.12, sign * 0.86, -0.18, -0.52],
        [0.50, -0.06, -0.18, 0.028, 0.92, sign * 0.78, -0.28, -0.56],
        [0.44, -0.11, -0.32, 0.024, 0.74, sign * 0.68, -0.36, -0.62],
      ];
      for (const [qx, qy, qz, rad, len, dx, dy, dz] of cheekQuills) {
        headSpikeGeos.push(
          bakeDirected(
            makeCurvedSpikeGeo(rad, len, 0.08, 0, spikeRadial, spikeLenSegs),
            sign * qx,
            qy,
            qz,
            dx,
            dy,
            dz
          )
        );
      }

      // Primary Long Curved Upper Front Fang
      headFangGeos.push(
        bakeTransformed(
          makeCurvedSpikeGeo(0.034, 0.40, -0.055, 0, 6, 3),
          sign * 0.125,
          -0.02,
          1.16,
          Math.PI - 0.11,
          0,
          sign * -0.05
        ),
        bakeTransformed(
          makeCurvedSpikeGeo(0.018, 0.25, -0.04, 0, 5, 2),
          sign * 0.085,
          -0.01,
          0.92,
          Math.PI - 0.22,
          0,
          sign * -0.04
        ),
        bakeTransformed(
          makeCurvedSpikeGeo(0.017, 0.23, -0.04, 0, 5, 2),
          sign * 0.11,
          -0.01,
          0.72,
          Math.PI - 0.24,
          0,
          sign * -0.04
        ),
        bakeTransformed(
          makeCurvedSpikeGeo(0.016, 0.21, -0.035, 0, 5, 2),
          sign * 0.13,
          -0.01,
          0.52,
          Math.PI - 0.26,
          0,
          sign * -0.04
        )
      );

      // Dense Picket-Fence Curtain of Thin Razor Upper Needle Teeth (9 per side)
      for (let f = 0; f < 9; f++) {
        const tz = 1.04 - f * 0.105;
        const tx = sign * (0.15 + f * 0.030);
        const tLen = (f % 2 === 0 ? 0.26 : 0.18) + ((f * 5 + (sign > 0 ? 1 : 0)) % 3) * 0.018;
        const rake = ((f % 3) - 1) * 0.04;
        headFangGeos.push(
          bakeTransformed(
            makeCurvedSpikeGeo(0.014, tLen, -0.03, 0, 5, 2),
            tx,
            -0.015,
            tz,
            Math.PI - 0.06 + rake,
            0,
            sign * -0.06
          )
        );
      }

      // Continuous Sculpted Upper Alveolar Gum Arcade hugging every tooth & fang root
      const upperGumCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sign * 0.06, -0.02, 1.24),
        new THREE.Vector3(sign * 0.125, -0.018, 1.15),
        new THREE.Vector3(sign * 0.22, -0.015, 0.78),
        new THREE.Vector3(sign * 0.34, -0.018, 0.40),
        new THREE.Vector3(sign * 0.41, -0.030, 0.06),
      ]);
      headGumsGeos.push(
        finalizeStandardGeo(new THREE.TubeGeometry(upperGumCurve, medOrHigh ? 14 : 9, 0.046, 7, false), false)
      );
      headGumsGeos.push(
        bakeTransformed(
          finalizeStandardGeo(new THREE.SphereGeometry(0.064, 8, 6), false),
          sign * 0.125,
          -0.02,
          1.16,
          0,
          0,
          0,
          0.95,
          0.82,
          1.2
        )
      );
    }

    // Complete Sealed Upper Palate & Oral Vault (zero holes between teeth & skull)
    headMouthGeos.push(makeUpperOralCavityGeo(medOrHigh));

    // Muscular pharyngeal throat entrance rings + deep sealed esophagus tunnel
    for (let ring = 0; ring < 3; ring++) {
      const rz = 0.24 - ring * 0.18;
      const rad = 0.30 - ring * 0.036;
      const targetList = ring < 2 ? headMouthGeos : headThroatDarkGeos;
      targetList.push(
        bakeTransformed(
          finalizeStandardGeo(new THREE.TorusGeometry(rad, 0.064, 8, 14), false),
          0,
          -0.05 - ring * 0.02,
          rz,
          0,
          0,
          0,
          1.12,
          0.88,
          1.0
        )
      );
    }

    // Crimson ribbed pharynx transitioning seamlessly into a sealed pitch-black gullet tunnel (z=0.28 .. -1.32)
    headMouthGeos.push(
      makeGulletTunnelGeo(0.28, -0.34, 0.38, 0.26, 0.31, 0.22, -0.04, -0.08, false, medOrHigh)
    );
    headThroatDarkGeos.push(
      makeGulletTunnelGeo(-0.08, -1.32, 0.32, 0.23, 0.20, 0.16, -0.06, -0.18, true, medOrHigh)
    );

    mergeAndAdd(this.headGroup, headBodyGeos, mats.snakeBody, castHeadShadow, true);
    mergeAndAdd(this.headGroup, headSpikeGeos, mats.snakeSpike, castHeadShadow, true);
    mergeAndAdd(this.headGroup, headFangGeos, mats.snakeFang, false);
    mergeAndAdd(this.headGroup, headMouthGeos, mats.snakeMouth, false);
    mergeAndAdd(this.headGroup, headGumsGeos, mats.snakeGums, false);
    mergeAndAdd(this.headGroup, headThroatDarkGeos, mats.snakeThroatDark, false);
    mergeAndAdd(this.headGroup, headEyeGeos, mats.snakeEye, false);

    // Articulated fleshy inner-cheek webs bridging upper cranium & lower jaw hinge corners
    const cheekWebGeo = track(
      bakeTransformed(
        finalizeStandardGeo(new THREE.SphereGeometry(0.18, 8, 8), false),
        0,
        -0.14,
        0.14,
        0,
        0,
        0,
        0.34,
        1.0,
        1.75
      )
    );
    this.cheekWebL = new THREE.Mesh(cheekWebGeo, mats.snakeMouth);
    this.cheekWebR = new THREE.Mesh(cheekWebGeo, mats.snakeMouth);
    this.cheekWebL.position.set(-0.35, -0.02, 0.04);
    this.cheekWebR.position.set(0.35, -0.02, 0.04);
    this.headGroup.add(this.cheekWebL, this.cheekWebR);

    // Armored ventral throat bridge sealing the underside gap beneath jaw hinge -> neck
    const throatBridgeGeo = track(
      finalizeStandardGeo(new THREE.SphereGeometry(0.36, 10, 8), true)
    );
    this.jawThroatBridge = new THREE.Mesh(throatBridgeGeo, mats.snakeBody);
    this.jawThroatBridge.position.set(0, -0.22, -0.24);
    this.jawThroatBridge.scale.set(0.95, 0.56, 1.35);
    this.headGroup.add(this.jawThroatBridge);

    this.headGroup.scale.setScalar(HEAD_SCALE);
    this.mouthAnchor.position.set(0, -0.04, 0.62);
    this.gulletAnchor.position.set(0, -0.09, -0.34);
    this.skullCenterAnchor.position.set(0, 0.06, 0.34);
    this.neckAnchor.position.set(0, -0.10, -0.44);
    this.headGroup.add(this.mouthAnchor, this.gulletAnchor, this.skullCenterAnchor, this.neckAnchor);

    // -------------------------------------------------------------------------
    // 2. HINGED POINTED LOWER MANDIBLE WITH WET GUMS, MUSCULAR TONGUE & NEEDLE FANGS
    // -------------------------------------------------------------------------
    this.jawGroup.position.set(0, -0.05, -0.02);
    const jawBodyGeos = [makeSculptedLowerJawGeo(medOrHigh)];
    const jawMouthGeos = [makeLowerOralFloorGeo(medOrHigh)];
    const jawGumsGeos: THREE.BufferGeometry[] = [];
    const jawFangGeos: THREE.BufferGeometry[] = [];
    const jawSpikeGeos: THREE.BufferGeometry[] = [];

    // Jagged downward-and-backward chin keel spikes
    jawSpikeGeos.push(
      bakeTransformed(makeCurvedSpikeGeo(0.036, 0.36, 0.08, 0, 5, 3), 0, -0.08, 1.14, -2.55, 0, 0),
      bakeTransformed(makeCurvedSpikeGeo(0.034, 0.48, 0.10, 0, 5, 3), 0, -0.14, 0.90, -2.42, 0, 0),
      bakeTransformed(makeCurvedSpikeGeo(0.030, 0.44, 0.10, 0, 5, 3), 0, -0.18, 0.64, -2.35, 0, 0),
      bakeTransformed(makeCurvedSpikeGeo(0.026, 0.38, 0.08, 0, 5, 3), 0, -0.20, 0.38, -2.30, 0, 0)
    );

    for (const sign of [-1, 1]) {
      // Continuous lower wet alveolar gum arcade hugging tooth roots cleanly
      const lowerGumCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sign * 0.045, -0.005, 1.18),
        new THREE.Vector3(sign * 0.105, 0.005, 1.11),
        new THREE.Vector3(sign * 0.19, 0.008, 0.74),
        new THREE.Vector3(sign * 0.29, 0.010, 0.36),
        new THREE.Vector3(sign * 0.35, 0.015, 0.04),
      ]);
      jawGumsGeos.push(
        finalizeStandardGeo(new THREE.TubeGeometry(lowerGumCurve, medOrHigh ? 12 : 8, 0.044, 6, false), false)
      );

      // Lower front canine fang
      jawFangGeos.push(
        bakeTransformed(
          makeCurvedSpikeGeo(0.028, 0.34, 0.045, 0, 6, 3),
          sign * 0.105,
          0.01,
          1.13,
          0.20,
          0,
          sign * -0.05
        )
      );
      // Dense lower needle teeth row (8 per side)
      for (let f = 0; f < 8; f++) {
        const tz = 1.00 - f * 0.115;
        const tx = sign * (0.13 + f * 0.028);
        const tLen = f % 2 === 0 ? 0.24 : 0.16;
        jawFangGeos.push(
          bakeTransformed(
            makeCurvedSpikeGeo(0.013, tLen, 0.028, 0, 5, 2),
            tx,
            0.01,
            tz,
            0.12,
            0,
            sign * -0.05
          )
        );
      }

      // Lower jaw cheek-hang spines
      for (let b = 0; b < 3; b++) {
        jawSpikeGeos.push(
          bakeDirected(
            makeCurvedSpikeGeo(0.024 - b * 0.003, 0.66 - b * 0.08, 0.06, 0, 5, 3),
            sign * (0.18 + b * 0.07),
            -0.12 - b * 0.02,
            0.84 - b * 0.28,
            sign * 0.78,
            -0.44 - b * 0.05,
            -0.42
          )
        );
      }
    }

    // Muscular writhing forked tongue mounted in jaw floor
    const tongueStem = bakeTransformed(
      makeCurvedSpikeGeo(0.052, 0.68, -0.06, 0, 7, 5),
      0,
      0.02,
      0.24,
      Math.PI / 2 - 0.12,
      0,
      0
    );
    const tongueForkL = bakeDirected(
      makeCurvedSpikeGeo(0.022, 0.30, 0.04, 0, 5, 3),
      -0.02,
      0.09,
      0.86,
      -0.28,
      0.16,
      0.94
    );
    const tongueForkR = bakeDirected(
      makeCurvedSpikeGeo(0.022, 0.30, 0.04, 0, 5, 3),
      0.02,
      0.09,
      0.86,
      0.28,
      0.16,
      0.94
    );
    mergeAndAdd(this.tongueGroup, [tongueStem, tongueForkL, tongueForkR], mats.snakeGums, false);
    this.jawGroup.add(this.tongueGroup);

    // Glistening saliva droplets clinging to upper front fangs
    const fangDropGeos: THREE.BufferGeometry[] = [];
    for (const sign of [-1, 1]) {
      fangDropGeos.push(
        bakeTransformed(
          finalizeStandardGeo(new THREE.SphereGeometry(0.024, 6, 6), false),
          sign * 0.125,
          -0.36,
          1.18,
          0,
          0,
          0,
          0.7,
          1.75,
          0.7
        )
      );
    }
    mergeAndAdd(this.headGroup, fangDropGeos, mats.snakeSaliva, false);

    // Dynamic stretching saliva/mucus strands bridging upper & lower teeth during jaw unhinging
    const strandUnitGeo = track(new THREE.CylinderGeometry(0.0085, 0.006, 1, 5, 1, false));
    const strandAnchors: Array<[number, number, number, number, number, number, number]> = [
      [-0.13, -0.08, 1.12, -0.11, 0.04, 1.08, 1.45],
      [0.13, -0.08, 1.12, 0.11, 0.04, 1.08, 1.45],
      [-0.21, -0.05, 0.84, -0.18, 0.03, 0.80, 1.55],
      [0.21, -0.05, 0.84, 0.18, 0.03, 0.80, 1.55],
      [-0.29, -0.03, 0.56, -0.25, 0.02, 0.54, 1.62],
      [0.29, -0.03, 0.56, 0.25, 0.02, 0.54, 1.62],
    ];
    for (const [ux, uy, uz, lx, ly, lz, maxStretch] of strandAnchors) {
      const m = new THREE.Mesh(strandUnitGeo, mats.snakeSaliva);
      m.visible = false;
      this.headGroup.add(m);
      this.salivaStrands.push({
        mesh: m,
        upperAnchor: new THREE.Vector3(ux, uy, uz),
        lowerLocalAnchor: new THREE.Vector3(lx, ly, lz),
        maxJawStretch: maxStretch,
      });
    }

    mergeAndAdd(this.jawGroup, jawBodyGeos, mats.snakeBody, castHeadShadow, true);
    mergeAndAdd(this.jawGroup, jawMouthGeos, mats.snakeMouth, false);
    mergeAndAdd(this.jawGroup, jawGumsGeos, mats.snakeGums, false);
    mergeAndAdd(this.jawGroup, jawFangGeos, mats.snakeFang, false);
    mergeAndAdd(this.jawGroup, jawSpikeGeos, mats.snakeSpike, false);
    this.headGroup.add(this.jawGroup);

    // Inner-mouth arterial crimson glow illuminating fangs, wet gums & saliva strands
    this.mawLight = new THREE.PointLight(0x9a101a, 1.45, 7.5, 1.7);
    this.mawLight.position.set(0, 0.01, 0.86);
    this.mawLight.visible = medOrHigh && !isSoftwareGl;
    this.headGroup.add(this.mawLight);

    this.root.add(this.headGroup);

    // -------------------------------------------------------------------------
    // 3. INSTANCED 38-SEGMENT OBSIDIAN ARMORED BODY + TRANSVERSE VENTRAL PLATES + SCYTHE SPINES
    // -------------------------------------------------------------------------
    const dorsalBaseGeo = track(makeArmoredTorsoGeo(medOrHigh));
    const bellyBaseGeo = track(makeBellyArmorPlateGeo(medOrHigh));
    const dorsalSpikeGeo = track(makeCurvedScytheSpineGeo(0.046, 1.05, 0.44, 0.46));
    const flankSpikeGeo = track(makeCurvedSpikeGeo(0.062, 0.94, 0.20, 0, spikeRadial, spikeLenSegs));

    this.dorsalInst = new THREE.InstancedMesh(dorsalBaseGeo, mats.snakeBody, SEGMENT_COUNT);
    this.bellyInst = new THREE.InstancedMesh(bellyBaseGeo, mats.snakeBelly, SEGMENT_COUNT);
    this.dorsalSpikeInst = new THREE.InstancedMesh(
      dorsalSpikeGeo,
      mats.snakeSpike,
      this.dorsalSpikeCount
    );
    const MAX_FLANK_SEGS = 27;
    this.flankSpikeInst = new THREE.InstancedMesh(
      flankSpikeGeo,
      mats.snakeSpike,
      MAX_FLANK_SEGS * 2
    );
    this.flankSpikeInst.count = this.flankSpikeSegs * 2;

    this.dorsalInst.frustumCulled = false;
    this.bellyInst.frustumCulled = false;
    this.dorsalSpikeInst.frustumCulled = false;
    this.flankSpikeInst.frustumCulled = false;

    this.dorsalInst.castShadow = castHeadShadow;
    this.dorsalInst.receiveShadow = true;
    this.bellyInst.receiveShadow = true;
    this.dorsalSpikeInst.castShadow = castHeadShadow;

    // Muscular serpentine body (~25.4m extended structure) preserving massive skull & thick anterior trunk
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const t = i / (SEGMENT_COUNT - 1);
      let radius: number;
      if (t < 0.18) {
        radius = THREE.MathUtils.lerp(0.46, 0.72, Math.sin((t / 0.18) * (Math.PI * 0.5)));
      } else if (t < 0.34) {
        radius = THREE.MathUtils.lerp(0.72, 0.67, (t - 0.18) / 0.16);
      } else {
        radius = THREE.MathUtils.lerp(0.67, 0.10, Math.pow((t - 0.34) / 0.66, 1.16));
      }
      this.segmentRadii.push(radius);
      this.segPositions.push(new THREE.Vector3());
    }

    this.root.add(this.dorsalInst, this.bellyInst, this.dorsalSpikeInst, this.flankSpikeInst);
    this.resetSpine(new THREE.Vector3(0, 0, 0), 0);
  }

  public resetSpine(headBasePos: THREE.Vector3, yaw: number): void {
    this.spineHistory.length = 0;
    this.liveHeadBase.copy(headBasePos);
    const backX = -Math.sin(yaw);
    const backZ = -Math.cos(yaw);
    for (let i = 0; i < MAX_HISTORY; i++) {
      const dist = i * HISTORY_STEP;
      this.spineHistory.push(
        new THREE.Vector3(
          headBasePos.x + backX * dist,
          headBasePos.y,
          headBasePos.z + backZ * dist
        )
      );
    }
    this.smoothedSpeed = 0;
    this.prevYaw = yaw;
    this.smoothedYawRate = 0;
    this.smoothedBank = 0;
    this.currentHeadLift = 0.88;
    this.currentJawOpen = 0.08;
    this.currentSlopePitch = 0;
    this.observeBlend = 0;
    this.trackedHeadPitch = 0;
    this.trackedHeadYawOff = 0;
    this.segInitDone = false;
    this.lodAccum = 0;
    this.updatePose(headBasePos, yaw, 0, 0.88, 0.08, 0, 0, 0);
  }

  private sampleSpineAtDist(targetDist: number, out: THREE.Vector3): void {
    if (this.spineHistory.length === 0) {
      out.copy(this.liveHeadBase);
      return;
    }
    let accum = 0;
    let prev = this.liveHeadBase;
    for (let i = 0; i < this.spineHistory.length; i++) {
      const next = this.spineHistory[i];
      const segLen = prev.distanceTo(next);
      if (accum + segLen >= targetDist) {
        const remain = targetDist - accum;
        const alpha = segLen > 1e-5 ? remain / segLen : 0;
        out.copy(prev).lerp(next, alpha);
        return;
      }
      accum += segLen;
      prev = next;
    }
    out.copy(this.spineHistory[this.spineHistory.length - 1]);
  }

  public setQuality(q: GraphicsQuality, isSoftwareGl: boolean): void {
    const castHeadShadow = q === 'high' && !isSoftwareGl;
    this.lodDistance = q === 'high' ? 75 : q === 'medium' ? 62 : 48;
    this.flankSpikeSegs = q === 'high' ? 27 : q === 'medium' ? 22 : 17;
    this.flankSpikeInst.count = this.flankSpikeSegs * 2;
    this.dorsalInst.castShadow = castHeadShadow;
    this.dorsalSpikeInst.castShadow = castHeadShadow;
    for (let i = 0; i < this.headShadowMeshes.length; i++) {
      this.headShadowMeshes[i].castShadow = castHeadShadow;
    }
    if (this.mawLight) {
      this.mawLight.visible = q !== 'low' && !isSoftwareGl;
    }
  }

  public getLodDistance(): number {
    return this.lodDistance;
  }

  private updateHeadArticulation(
    jawOpen: number,
    elapsed: number,
    showSaliva: boolean
  ): void {
    // Quadrate jaw unhinge: drops downward and backward slightly as gape widens past 0.55 rad
    const quadrateDrop = Math.max(0, jawOpen - 0.55);
    this.jawGroup.position.set(0, -0.05 - quadrateDrop * 0.11, -0.02 - quadrateDrop * 0.075);
    this.jawGroup.rotation.x = jawOpen;

    // Stretch fleshy inner-cheek webs and ventral throat bridge across the hinge gap
    const jawOpenRatio = THREE.MathUtils.clamp((jawOpen - 0.08) / 1.56, 0, 1);
    const webScaleX = 1.0 - jawOpenRatio * 0.14;
    const webScaleY = 0.85 + jawOpenRatio * 1.9;
    const webScaleZ = 1.0 + jawOpenRatio * 0.28;
    const webPosY = -0.02 - jawOpenRatio * 0.09;
    const webPosZ = 0.04 - jawOpenRatio * 0.04;
    const webPitch = jawOpen * 0.44;
    const webInwardTilt = 0.05 + jawOpenRatio * 0.08;

    this.cheekWebL.position.set(-0.35, webPosY, webPosZ);
    this.cheekWebL.rotation.set(webPitch, 0, webInwardTilt);
    this.cheekWebL.scale.set(webScaleX, webScaleY, webScaleZ);

    this.cheekWebR.position.set(0.35, webPosY, webPosZ);
    this.cheekWebR.rotation.set(webPitch, 0, -webInwardTilt);
    this.cheekWebR.scale.set(webScaleX, webScaleY, webScaleZ);

    this.jawThroatBridge.position.set(
      0,
      -0.22 - jawOpenRatio * 0.12 - quadrateDrop * 0.05,
      -0.24 - jawOpenRatio * 0.05
    );
    this.jawThroatBridge.rotation.set(jawOpen * 0.34, 0, 0);
    this.jawThroatBridge.scale.set(
      0.95 + jawOpenRatio * 0.12,
      0.56 + jawOpenRatio * 0.42,
      1.35 + jawOpenRatio * 0.14
    );

    // Muscular forked tongue flicker & curl inside open jaws
    const tongueOut = THREE.MathUtils.clamp((jawOpen - 0.18) * 1.1, 0, 1);
    this.tongueGroup.position.set(
      Math.sin(elapsed * 9.5) * 0.03 * tongueOut,
      0.015 + Math.sin(elapsed * 6.2) * 0.018 * tongueOut,
      0.04 + tongueOut * 0.14
    );
    this.tongueGroup.rotation.set(
      Math.sin(elapsed * 11.4) * 0.16 * tongueOut,
      Math.sin(elapsed * 7.8) * 0.22 * tongueOut,
      0
    );

    // Update dynamic stretching saliva strands bridging upper gums to lower mandible (zero alloc)
    this.jawGroup.updateMatrix();
    _jawMat.copy(this.jawGroup.matrix);
    const activeSaliva = showSaliva && jawOpen >= 0.20;
    for (let i = 0; i < this.salivaStrands.length; i++) {
      const st = this.salivaStrands[i];
      if (!activeSaliva || jawOpen > st.maxJawStretch) {
        st.mesh.visible = false;
        continue;
      }
      _salivaUpper.copy(st.upperAnchor);
      _salivaLower.copy(st.lowerLocalAnchor).applyMatrix4(_jawMat);
      _salivaDir.subVectors(_salivaLower, _salivaUpper);
      const len = _salivaDir.length();
      if (len < 0.08) {
        st.mesh.visible = false;
        continue;
      }
      st.mesh.visible = true;
      _salivaMid.copy(_salivaUpper).add(_salivaLower).multiplyScalar(0.5);
      st.mesh.position.copy(_salivaMid);
      _salivaDir.divideScalar(len);
      _salivaQuat.setFromUnitVectors(_bakeUnitY, _salivaDir);
      st.mesh.quaternion.copy(_salivaQuat);
      const thinScale = THREE.MathUtils.clamp(1.18 - len * 0.42, 0.35, 1.15);
      st.mesh.scale.set(thinScale, len, thinScale);
    }

    this.headGroup.updateMatrixWorld(true);
  }

  private uploadSegmentMatrices(
    obs: number,
    gulpWaveT: number,
    elapsed: number,
    isCinematic = false
  ): void {
    this.neckAnchor.getWorldPosition(_neckSocket);
    const gulpTravel = gulpWaveT >= 0 ? THREE.MathUtils.clamp(gulpWaveT, 0, 1) * 15.5 : -6;
    let flankIdx = 0;

    for (let s = 0; s < SEGMENT_COUNT; s++) {
      const r = this.segmentRadii[s];
      const curPos = this.segPositions[s];
      const nextTarget = s === 0 ? _neckSocket : this.segPositions[s - 1];

      _tmpForward.subVectors(nextTarget, curPos);
      if (_tmpForward.lengthSq() > 1e-5) {
        _segRotMat.lookAt(nextTarget, curPos, _tmpUp);
        _segQuat.setFromRotationMatrix(_segRotMat);
      }

      let bulge = 1.0;
      if (isCinematic && s < 16) {
        if (gulpWaveT >= 0) {
          const gulpDist = s - gulpTravel;
          const waveBulge = Math.exp(-gulpDist * gulpDist * 0.34) * 0.85;
          const gulpPulse = Math.max(0, Math.sin(gulpWaveT * Math.PI * 6 - s * 0.5)) * 0.24;
          bulge = 1.0 + waveBulge + gulpPulse;
        } else {
          const breathExpand = (0.5 + 0.5 * Math.sin(elapsed * 4.2 - s * 0.32)) * 0.12;
          bulge = 1.0 + breathExpand * (1 - s / 16);
        }
      } else if (obs > 0.01 && s < 12) {
        const chestWeight = 1 - s / 12;
        const breathExpand = (0.5 + 0.5 * Math.sin(this.breathPhase * 1.3 - s * 0.25)) * 0.11;
        bulge = 1.0 + breathExpand * obs * chestWeight;
      }

      // Overlapping Armored Dorsal Segment
      _dummy.position.copy(curPos);
      _dummy.quaternion.copy(_segQuat);
      _dummy.scale.set(r * bulge, r * bulge, r);
      _dummy.updateMatrix();
      this.dorsalInst.setMatrixAt(s, _dummy.matrix);

      // Transverse Overlapping Ventral Armor Plate
      _dummy.position.copy(curPos);
      _dummy.quaternion.copy(_segQuat);
      _dummy.scale.set(r * 1.015 * bulge, r * 1.015 * bulge, r);
      _dummy.updateMatrix();
      this.bellyInst.setMatrixAt(s, _dummy.matrix);

      // Swept-Back Razor Dorsal Scythe Spines along extended spine
      if (s < this.dorsalSpikeCount) {
        const t = s / (SEGMENT_COUNT - 1);
        const jaggedVar = 0.86 + ((s * 7) % 5) * 0.08;
        const pitchVar = -0.24 + (((s * 3) % 3) - 1) * 0.05;
        const bladeH = r * (t < 0.28 ? 1.62 : THREE.MathUtils.lerp(1.50, 0.88, t)) * jaggedVar;
        _partOffset.set(0, r * 0.78 * bulge, -r * 0.08).applyQuaternion(_segQuat);
        _partQuat.setFromEuler(_spikeDummy.rotation.set(pitchVar, 0, 0));
        _spikeDummy.position.copy(curPos).add(_partOffset);
        _spikeDummy.quaternion.copy(_segQuat).multiply(_partQuat);
        _spikeDummy.scale.set(r * 0.86, bladeH, r * 1.04);
        _spikeDummy.updateMatrix();
        this.dorsalSpikeInst.setMatrixAt(s, _spikeDummy.matrix);
      }

      // Slender Swept Flank Spines along neck & anterior torso
      if (s < this.flankSpikeSegs) {
        const flankScale = r * THREE.MathUtils.lerp(1.16, 0.62, s / this.flankSpikeSegs);
        const altSkew = (s % 2 === 0 ? 1 : -1) * 0.08;
        for (const sign of [-1, 1]) {
          _partOffset
            .set(sign * r * 0.86 * bulge, r * (0.28 + altSkew) * bulge, -r * 0.05)
            .applyQuaternion(_segQuat);
          _partQuat.setFromEuler(
            _flankDummy.rotation.set(-0.76 + altSkew, sign * 0.42, sign * -0.94)
          );
          _flankDummy.position.copy(curPos).add(_partOffset);
          _flankDummy.quaternion.copy(_segQuat).multiply(_partQuat);
          _flankDummy.scale.set(flankScale * 0.78, flankScale * 1.18, flankScale * 0.88);
          _flankDummy.updateMatrix();
          this.flankSpikeInst.setMatrixAt(flankIdx++, _flankDummy.matrix);
        }
      }
    }

    this.dorsalInst.instanceMatrix.needsUpdate = true;
    this.bellyInst.instanceMatrix.needsUpdate = true;
    this.dorsalSpikeInst.instanceMatrix.needsUpdate = true;
    this.flankSpikeInst.instanceMatrix.needsUpdate = true;
  }

  /**
   * Direct zero-allocation pose driver for the standalone 5-phase capture cinematic.
   * Positions head, jaws, eyes, saliva, maw light, and arches/coils torso seamlessly without nav history lag.
   */
  public applyCinematicPose(pose: SnakeCinematicPose): void {
    const clampedJaw = THREE.MathUtils.clamp(pose.jawOpen, 0.04, 1.66);
    this.currentJawOpen = clampedJaw;

    this.headGroup.position.copy(pose.headPos);
    this.headGroup.rotation.set(pose.headPitch, pose.headYaw, pose.headRoll);
    this.updateHeadArticulation(clampedJaw, pose.elapsed, pose.showSaliva);

    this.eyeMat.emissiveIntensity = pose.eyeEmissive;
    this.mouthMat.emissiveIntensity = pose.mouthEmissive;
    this.gumsMat.emissiveIntensity = pose.gumsEmissive;
    if (this.mawLight) {
      this.mawLight.intensity = this.mawLight.visible ? pose.mawLightIntensity : 0;
    }

    this.neckAnchor.getWorldPosition(_neckSocket);
    _cinForward.set(Math.sin(pose.headYaw), 0, Math.cos(pose.headYaw));
    _cinBack.copy(_cinForward).negate();
    _cinSide.crossVectors(_tmpUp, _cinForward).normalize();

    const floorY = pose.coilCenter.y;
    const baseAngle = pose.headYaw + Math.PI;
    const neckCount = 15;

    for (let s = 0; s < SEGMENT_COUNT; s++) {
      const r = this.segmentRadii[s];
      const groundY = floorY + r * 0.54;
      if (s < neckCount) {
        const u = (s + 1) / (neckCount + 1);
        const curveOut = Math.sin(u * Math.PI * 0.82);
        const dropY = THREE.MathUtils.lerp(_neckSocket.y, groundY, Math.pow(u, 0.85));
        _cinAnchor
          .copy(_neckSocket)
          .addScaledVector(_cinBack, u * 2.55)
          .addScaledVector(
            _cinSide,
            Math.sin(pose.neckPulsePhase - s * 0.38) * 0.24 * curveOut +
              (pose.gulpWaveT >= 0 ? Math.sin(pose.gulpWaveT * Math.PI * 6 - s * 0.45) * 0.30 * (1 - u) : 0)
          );
        _cinAnchor.lerp(
          _targetSegPos.set(
            pose.coilCenter.x + Math.sin(baseAngle) * pose.coilRadius,
            groundY,
            pose.coilCenter.z + Math.cos(baseAngle) * pose.coilRadius
          ),
          u * u
        );
        this.segPositions[s].set(_cinAnchor.x, Math.max(groundY, dropY), _cinAnchor.z);
      } else {
        const coilIndex = s - neckCount;
        const coilT = coilIndex / Math.max(1, SEGMENT_COUNT - neckCount);
        const spiralAngle = baseAngle + coilT * Math.PI * 2.6;
        const rad = THREE.MathUtils.lerp(pose.coilRadius, Math.max(0.75, pose.coilRadius * 0.46), coilT);
        const sway = Math.sin(pose.neckPulsePhase * 0.85 - coilIndex * 0.3) * 0.08;
        this.segPositions[s].set(
          pose.coilCenter.x + Math.sin(spiralAngle) * (rad + sway),
          groundY,
          pose.coilCenter.z + Math.cos(spiralAngle) * (rad + sway)
        );
      }
    }
    this.segInitDone = true;
    this.uploadSegmentMatrices(0, pose.gulpWaveT, pose.elapsed, true);
  }

  public updatePose(
    headBasePos: THREE.Vector3,
    yaw: number,
    targetSpeed: number,
    targetHeadLift: number,
    targetJawOpen: number,
    dt: number,
    elapsed: number,
    distToCam = 0,
    slopePitch = 0,
    isObserved = false,
    lookTargetPos?: THREE.Vector3,
    maxPosYawOff = 0.48,
    maxNegYawOff = 0.48,
    sameFloorAsCam = true
  ): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);

    // Smooth acceleration & deceleration (zero abrupt speed snaps)
    this.smoothedSpeed = THREE.MathUtils.damp(this.smoothedSpeed, targetSpeed, 6.5, safeDt);
    const activeSpeed = this.smoothedSpeed;
    const moveBlend = THREE.MathUtils.smoothstep(activeSpeed, 0.08, 1.5);

    // Smooth observation coil/uncoil weight (slow intimidating rise, fluid drop into chase)
    this.observeBlend = THREE.MathUtils.damp(
      this.observeBlend,
      isObserved ? 1 : 0,
      isObserved ? 2.4 : 4.6,
      safeDt
    );
    const obs = this.observeBlend;

    // Monotonic phase progression (continuous across start/stop transitions — never resets or jumps)
    this.breathPhase += safeDt * THREE.MathUtils.lerp(1.65, 2.05, obs);
    this.slitherPhase += safeDt * THREE.MathUtils.lerp(0.55, 2.25 + activeSpeed * 0.85, moveBlend);

    // Subtle living jaw snarl & deep chest breathing
    const jawBreathing = Math.sin(this.breathPhase * 1.35) * THREE.MathUtils.lerp(0.032, 0.065, obs);
    const goalJaw = THREE.MathUtils.clamp(targetJawOpen + jawBreathing, 0.04, 1.66);

    // Raise head & towering neck smoothly during observation while respecting hallway headroom
    const obsHeadGoal = Math.max(targetHeadLift, 2.18);
    const finalHeadLift = THREE.MathUtils.lerp(targetHeadLift, obsHeadGoal, obs);

    this.currentHeadLift = THREE.MathUtils.damp(
      this.currentHeadLift,
      finalHeadLift,
      isObserved ? 3.0 : 6.2,
      safeDt
    );
    this.currentJawOpen = THREE.MathUtils.damp(this.currentJawOpen, goalJaw, 10.5, safeDt);
    this.currentSlopePitch = THREE.MathUtils.damp(this.currentSlopePitch, slopePitch, 8.5, safeDt);

    // Low-pass filtered turn rate banking (eliminates frame-to-frame dt derivative jitter)
    let yawDiff = ((yaw - this.prevYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.prevYaw = yaw;
    const rawYawRate = safeDt > 0.002 ? THREE.MathUtils.clamp(yawDiff / safeDt, -5.5, 5.5) : 0;
    this.smoothedYawRate = THREE.MathUtils.damp(this.smoothedYawRate, rawYawRate, 6.5, safeDt);
    const targetBank = THREE.MathUtils.clamp(this.smoothedYawRate * 0.045 * moveBlend, -0.15, 0.15);
    this.smoothedBank = THREE.MathUtils.damp(this.smoothedBank, targetBank, 7.0, safeDt);

    // 1. Maintain fine-grained 3D ground/stair-contact spline breadcrumbs
    this.liveHeadBase.copy(headBasePos);
    if (this.spineHistory.length === 0) {
      this.spineHistory.push(headBasePos.clone());
    } else {
      let guard = 0;
      while (this.spineHistory[0].distanceTo(headBasePos) >= HISTORY_STEP && guard < 24) {
        const anchor = this.spineHistory[0];
        const stepVec = _sampleAhead.subVectors(headBasePos, anchor).normalize().multiplyScalar(HISTORY_STEP);
        this.spineHistory.unshift(anchor.clone().add(stepVec));
        if (this.spineHistory.length > MAX_HISTORY) {
          this.spineHistory.pop();
        }
        guard++;
      }
    }

    // Distant & off-floor LOD throttling skips full jaw/saliva/47-segment uploads when unseen
    const lodInterval =
      distToCam > this.lodDistance
        ? 0.16
        : !sameFloorAsCam && distToCam > 16
        ? 0.12
        : distToCam > 32
        ? 0.08
        : 0;
    if (lodInterval > 0 && safeDt > 0 && !isObserved && obs < 0.05 && this.segInitDone) {
      this.lodAccum += safeDt;
      if (this.lodAccum < lodInterval) {
        this.headGroup.position.set(headBasePos.x, headBasePos.y + this.currentHeadLift, headBasePos.z);
        this.headGroup.rotation.set(0, yaw, 0);
        return;
      }
      this.lodAccum = 0;
    } else {
      this.lodAccum = 0;
    }

    // 2. Smooth Head Transform, Direct Camera Eye-Contact Tracking, Quadrate Jaw Unhinge & Saliva/Tongue
    const breathLift = Math.sin(this.breathPhase) * THREE.MathUtils.lerp(0.032, 0.068, obs) * (1 - moveBlend * 0.45);
    const headWorldY = headBasePos.y + this.currentHeadLift + breathLift;

    let goalPitchOff = 0;
    let goalYawOff = 0;
    if (isObserved && lookTargetPos) {
      _toLookEye.set(
        lookTargetPos.x - headBasePos.x,
        lookTargetPos.y - headWorldY,
        lookTargetPos.z - headBasePos.z
      );
      const horizEye = Math.hypot(_toLookEye.x, _toLookEye.z);
      if (horizEye > 0.25) {
        const rawAimPitch = -Math.atan2(_toLookEye.y, horizEye);
        goalPitchOff = THREE.MathUtils.clamp(rawAimPitch, -0.52, 0.44);

        const targetEyeYaw = Math.atan2(_toLookEye.x, _toLookEye.z);
        let relYaw = ((targetEyeYaw - yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (relYaw < -Math.PI) relYaw += Math.PI * 2;
        goalYawOff = THREE.MathUtils.clamp(relYaw, -maxNegYawOff, maxPosYawOff);
      }
    }
    this.trackedHeadPitch = THREE.MathUtils.damp(this.trackedHeadPitch, goalPitchOff, 5.5, safeDt);
    this.trackedHeadYawOff = THREE.MathUtils.clamp(
      THREE.MathUtils.damp(this.trackedHeadYawOff, goalYawOff, 5.5, safeDt),
      -maxNegYawOff,
      maxPosYawOff
    );

    const rawSlitherYaw =
      Math.sin(this.slitherPhase) * THREE.MathUtils.lerp(0.012, 0.068, moveBlend) * (1 - obs * 0.65) +
      Math.sin(this.breathPhase * 0.85) * 0.042 * obs +
      this.trackedHeadYawOff;
    const slitherYaw = THREE.MathUtils.clamp(rawSlitherYaw, -maxNegYawOff, maxPosYawOff);
    const basePoisePitch = THREE.MathUtils.lerp(
      targetHeadLift > 1.1 ? -0.10 : 0.04,
      this.trackedHeadPitch,
      obs
    );
    const headPitch =
      basePoisePitch +
      THREE.MathUtils.clamp(this.currentSlopePitch * 0.72, -0.34, 0.34) * (1 - obs * 0.5) +
      Math.sin(this.breathPhase * 1.1) * 0.025 * obs;
    const headRoll =
      Math.sin(this.slitherPhase * 0.5) * 0.035 * moveBlend +
      this.smoothedBank +
      Math.sin(this.breathPhase * 0.72) * 0.055 * obs;

    this.headGroup.position.set(headBasePos.x, headWorldY, headBasePos.z);
    this.headGroup.rotation.set(headPitch, yaw + slitherYaw, headRoll);

    this.updateHeadArticulation(this.currentJawOpen, elapsed, true);

    // Terrifying dark eyes & moist glistening dark gums/palate
    this.eyeMat.emissiveIntensity =
      THREE.MathUtils.lerp(2.25, 2.95, obs) + Math.sin(elapsed * 4.2) * 0.28;
    this.mouthMat.emissiveIntensity = 0.28 + this.currentJawOpen * 0.12;
    this.gumsMat.emissiveIntensity = 0.18 + this.currentJawOpen * 0.1;
    if (this.mawLight) {
      this.mawLight.intensity = this.mawLight.visible
        ? THREE.MathUtils.lerp(0.65, 1.15, obs) + this.currentJawOpen * 0.45
        : 0;
    }

    const totalYaw = yaw + slitherYaw;

    // 3. Precompute all 47 segment world positions
    const waveScale = THREE.MathUtils.lerp(0.09, 1.0, moveBlend);
    const extraHeadLift = Math.max(0, this.currentHeadLift + breathLift - 0.54);
    const slopeTailDamp = 1 - Math.min(0.65, Math.abs(this.currentSlopePitch) * 2.0);
    const segDampRate = safeDt > 0 ? 1 - Math.exp(-30 * safeDt) : 1;
    const tailStart = 30;

    for (let s = 0; s < SEGMENT_COUNT; s++) {
      const dist = 0.52 + s * SEGMENT_SPACING;
      this.sampleSpineAtDist(dist, _targetSegPos);

      this.sampleSpineAtDist(Math.max(0, dist - 0.55), _sampleAhead);
      this.sampleSpineAtDist(dist + 0.55, _sampleBehind);
      _tmpForward.subVectors(_sampleAhead, _sampleBehind);
      const horizLen = Math.hypot(_tmpForward.x, _tmpForward.z);
      const slopeRatio = horizLen > 1e-4 ? Math.min(0.65, Math.abs(_tmpForward.y) / horizLen) : 0;
      _tmpForward.y = 0;
      if (_tmpForward.lengthSq() < 1e-5) {
        _tmpForward.set(Math.sin(totalYaw), 0, Math.cos(totalYaw));
      } else {
        _tmpForward.normalize();
      }
      _tmpSide.crossVectors(_tmpUp, _tmpForward).normalize();

      const neckBlend = Math.min(1, (s + 0.5) / 3.8);
      const waveAmp = Math.min(0.45, 0.09 + s * 0.0105) * waveScale * neckBlend;
      let wave = Math.sin(this.slitherPhase - s * 0.44) * waveAmp;

      if (obs > 0.01) {
        if (s < 11) {
          const neckCurveFactor = Math.sin(((s + 0.5) / 11) * Math.PI);
          wave += Math.sin(this.breathPhase * 0.9 - s * 0.25) * 0.14 * obs * neckCurveFactor;
        } else if (s >= tailStart) {
          const tailU = (s - (tailStart - 1)) / (SEGMENT_COUNT - tailStart);
          wave += Math.sin(this.breathPhase * 1.15 - tailU * 2.5) * 0.38 * tailU * obs * slopeTailDamp;
        }
      }
      _targetSegPos.addScaledVector(_tmpSide, wave);

      // Belly grounded flush on floor & staircase steps for mid-body and resting segments
      const slopeLiftFactor = 1 + slopeRatio * 0.18;
      const groundOffset = this.segmentRadii[s] * 0.54 * slopeLiftFactor;
      let archOffset = 0;
      if (s < 13) {
        const neckT = (s + 1) / 13.5;
        const cosineWeight = 0.5 * (1 + Math.cos(Math.PI * neckT));
        archOffset = extraHeadLift * cosineWeight;
      }

      // Natural raised S-curve tail while observed (segments 30..46), keeping mid-body 13..29 grounded
      let tailLiftOffset = 0;
      if (obs > 0.01 && s >= tailStart) {
        const tailU = (s - (tailStart - 1)) / (SEGMENT_COUNT - tailStart);
        const curveProfile = Math.pow(tailU, 1.32) * (0.85 + 0.32 * Math.sin(tailU * Math.PI * 0.85));
        const tipBreath = 1 + Math.sin(this.breathPhase * 1.25 - tailU * 1.6) * 0.08;
        tailLiftOffset = 1.56 * obs * slopeTailDamp * curveProfile * tipBreath;
      }

      _targetSegPos.y += groundOffset + archOffset + tailLiftOffset;

      if (!this.segInitDone || safeDt === 0) {
        this.segPositions[s].copy(_targetSegPos);
      } else {
        this.segPositions[s].lerp(_targetSegPos, segDampRate);
      }
    }
    this.segInitDone = true;

    this.uploadSegmentMatrices(obs, -1, elapsed, false);
  }

  public dispose(): void {
    this.disposables.forEach((g) => g.dispose());
  }
}
