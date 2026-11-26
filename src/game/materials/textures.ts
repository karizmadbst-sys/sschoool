import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeColorTex(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function finalizeDataTex(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function makeRawDataTex(
  data: Uint8Array,
  width: number,
  height: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
  isColor: boolean
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Fast deterministic periodic integer hash -> [0, 1)
function hash2(ix: number, iy: number, period: number): number {
  const wx = ((ix % period) + period) % period;
  const wy = ((iy % period) + period) % period;
  let n = (wx * 374761393 + wy * 668265263) ^ 0x5bf03635;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Smooth tileable value noise in [0, 1]
function periodicNoise(u: number, v: number, freq: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, freq);
  const b = hash2(ix + 1, iy, freq);
  const c = hash2(ix, iy + 1, freq);
  const d = hash2(ix + 1, iy + 1, freq);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

function periodicFbm(u: number, v: number, baseFreq: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += periodicNoise(u, v, freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function buildNormalFromHeight(
  heightField: Float32Array,
  size: number,
  strength: number
): Uint8Array {
  const normalData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = heightField[ym * size + xm];
      const t = heightField[ym * size + x];
      const tr = heightField[ym * size + xp];
      const l = heightField[y * size + xm];
      const r = heightField[y * size + xp];
      const bl = heightField[yp * size + xm];
      const b = heightField[yp * size + x];
      const br = heightField[yp * size + xp];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      normalData[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;
    }
  }
  return normalData;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

// Deterministic pseudo-random helper for drawing weathered graffiti/scratches
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface ProceduralTextureSet {
  terrazzoColor: THREE.DataTexture;
  terrazzoNormal: THREE.DataTexture;
  terrazzoRough: THREE.DataTexture;
  wallColor: THREE.DataTexture;
  wallNormal: THREE.DataTexture;
  wallRough: THREE.DataTexture;
  gymWoodColor: THREE.CanvasTexture;
  gymWoodNormal: THREE.DataTexture;
  gymWoodRough: THREE.DataTexture;
  oakColor: THREE.CanvasTexture;
  oakNormal: THREE.DataTexture;
  concreteColor: THREE.DataTexture;
  concreteNormal: THREE.DataTexture;
  concreteRough: THREE.DataTexture;
  courtyardStoneColor: THREE.DataTexture;
  courtyardStoneNormal: THREE.DataTexture;
  ceilingTileColor: THREE.CanvasTexture;
  ceilingTileNormal: THREE.DataTexture;
  ivyLeafColor: THREE.CanvasTexture;
  ivyLeafNormal: THREE.DataTexture;
  ivyLeafRough: THREE.CanvasTexture;
  vineBarkColor: THREE.DataTexture;
  vineBarkNormal: THREE.DataTexture;
  mossColor: THREE.DataTexture;
  horrorGraffitiAtlas: THREE.CanvasTexture;
  horrorGraffitiAtlas2: THREE.CanvasTexture;
  aoShadowTex: THREE.CanvasTexture;
  lightPoolTex: THREE.CanvasTexture;
  mistTex: THREE.CanvasTexture;
  brickColor: THREE.DataTexture;
  brickNormal: THREE.DataTexture;
  brickRough: THREE.DataTexture;
  rustMetalColor: THREE.DataTexture;
  rustMetalRough: THREE.DataTexture;
  puddleNormal: THREE.DataTexture;
  curtainColor: THREE.CanvasTexture;
  sparkTex: THREE.CanvasTexture;
  snakeScaleColor: THREE.DataTexture;
  snakeScaleNormal: THREE.DataTexture;
  snakeScaleRoughness: THREE.DataTexture;
  snakeScaleEmissive: THREE.DataTexture;
  snakeBellyColor: THREE.DataTexture;
  snakeBellyNormal: THREE.DataTexture;
  snakeBellyRoughness: THREE.DataTexture;
  snakeBellyEmissive: THREE.DataTexture;
  snakeHornColor: THREE.DataTexture;
  snakeHornNormal: THREE.DataTexture;
  snakeHornRoughness: THREE.DataTexture;
  snakeFangColor: THREE.CanvasTexture;
  snakeFangRoughness: THREE.CanvasTexture;
  snakeEyeColor: THREE.CanvasTexture;
  snakeMouthColor: THREE.CanvasTexture;
  lockerColor: THREE.CanvasTexture;
  lockerRough: THREE.CanvasTexture;
  brushedSteelColor: THREE.CanvasTexture;
  volumetricShaftTex: THREE.CanvasTexture;
  dustParticleTex: THREE.CanvasTexture;
  paperSheetTex: THREE.CanvasTexture;
  notebookCoverTex: THREE.CanvasTexture;
  floorGrimeTex: THREE.CanvasTexture;
  cobwebTex: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(
  maxAnisotropy: number,
  highDetail = true
): ProceduralTextureSet {
  const created: THREE.Texture[] = [];
  const track = <T extends THREE.Texture>(t: T): T => {
    created.push(t);
    return t;
  };

  const archSize = highDetail ? 512 : 256;

  // ---------------------------------------------------------------------------
  // 1. AGED SCHOOL TERRAZZO FLOOR (PBR Color + Normal + Reflective Roughness)
  // ---------------------------------------------------------------------------
  const tzHeight = new Float32Array(archSize * archSize);
  const tzColorData = new Uint8Array(archSize * archSize * 4);
  const tzRoughData = new Uint8Array(archSize * archSize * 4);

  for (let py = 0; py < archSize; py++) {
    const v = py / archSize;
    for (let px = 0; px < archSize; px++) {
      const u = px / archSize;

      // 2x2 large terrazzo tiles per repeat with recessed grout lines
      const tx = (u * 2) % 1;
      const ty = (v * 2) % 1;
      const edgeDist = Math.min(tx, 1 - tx, ty, 1 - ty);
      const grout = 1 - smoothstep(0.008, 0.024, edgeDist);

      const fleck = periodicNoise(u, v, 48);
      const fleck2 = periodicNoise(u + 0.31, v + 0.17, 96);
      const grime = periodicFbm(u, v, 4, 3);
      const dampPatch = smoothstep(0.56, 0.80, periodicFbm(u + 0.4, v + 0.2, 3, 2));

      // Subtle hairline cracks across aged tiles
      const cWarpU = u + (periodicFbm(u, v, 5, 2) - 0.5) * 0.08;
      const cWarpV = v + (periodicFbm(u + 0.5, v + 0.5, 5, 2) - 0.5) * 0.08;
      const crackLine = Math.abs(periodicFbm(cWarpU, cWarpV, 3, 3) - 0.5);
      const crack = smoothstep(0.014, 0.002, crackLine) * smoothstep(0.46, 0.72, grime);

      const speck = fleck > 0.78 ? 22 : fleck2 < 0.18 ? -20 : 0;
      const dirtTint = grime * 26 + grout * 48 + crack * 38 + dampPatch * 14;

      const r = Math.max(24, Math.min(200, Math.round(122 + speck - dirtTint)));
      const g = Math.max(26, Math.min(202, Math.round(125 + speck - dirtTint * 0.96)));
      const b = Math.max(28, Math.min(205, Math.round(127 + speck - dirtTint * 0.92 - dampPatch * 5)));

      tzHeight[py * archSize + px] = clamp01(0.75 - grout * 0.55 - crack * 0.45 + (fleck - 0.5) * 0.08);

      // Polished/damp waxed spots reflect softly (0.20..0.34), grout/dusty edges are matte (0.72..0.92)
      const roughVal = clamp01(
        0.26 + grime * 0.36 - dampPatch * 0.14 + grout * 0.52 + crack * 0.42
      );
      const rByte = Math.round(roughVal * 255);

      const idx = (py * archSize + px) * 4;
      tzColorData[idx] = r;
      tzColorData[idx + 1] = g;
      tzColorData[idx + 2] = b;
      tzColorData[idx + 3] = 255;

      tzRoughData[idx] = rByte;
      tzRoughData[idx + 1] = rByte;
      tzRoughData[idx + 2] = rByte;
      tzRoughData[idx + 3] = 255;
    }
  }
  const tzNormalData = buildNormalFromHeight(tzHeight, archSize, 2.2);
  const terrazzoColor = track(makeRawDataTex(tzColorData, archSize, archSize, 1, 1, maxAnisotropy, true));
  const terrazzoNormal = track(makeRawDataTex(tzNormalData, archSize, archSize, 1, 1, maxAnisotropy, false));
  const terrazzoRough = track(makeRawDataTex(tzRoughData, archSize, archSize, 1, 1, maxAnisotropy, false));

  // ---------------------------------------------------------------------------
  // 2. ABANDONED SCHOOL WALL (Aged Plaster, Peeling Paint, Moisture & Cracks)
  // ---------------------------------------------------------------------------
  const wHeight = new Float32Array(archSize * archSize);
  const wColorData = new Uint8Array(archSize * archSize * 4);
  const wRoughData = new Uint8Array(archSize * archSize * 4);

  for (let py = 0; py < archSize; py++) {
    // Remember Canvas/DataTexture row 0 maps to v=0 (bottom of wall) in DataTexture!
    // Wait: in Three.js DataTexture flipY is false by default (row 0 = v=0 = bottom of wall!).
    // So py=0 is bottom (baseboard), py=archSize-1 is top (ceiling)!
    const v = py / archSize;
    for (let px = 0; px < archSize; px++) {
      const u = px / archSize;

      const macroGrime = periodicFbm(u, v, 3, 3);
      const plasterGrain = periodicFbm(u, v, 24, 3);
      const finePits = periodicNoise(u, v, 64);

      // Wainscoting split: bottom 0..0.34 painted dark institutional slate-green, 0.34..0.37 trim, 0.37..1.0 stained cream plaster
      const isDado = v < 0.34;
      const isTrim = v >= 0.34 && v < 0.37;
      const baseboardGrime = smoothstep(0.18, 0.0, v) * 0.55;
      const ceilingDamp = smoothstep(0.76, 1.0, v) * 0.45;

      // Vertical water seepage streaks dripping down from top and dado seam
      const dripNoise = periodicNoise(u, 0.2, 14);
      const dripNoise2 = periodicNoise(u + 0.41, 0.5, 28);
      const dripReach = 0.62 - dripNoise * 0.42 - dripNoise2 * 0.16;
      const waterStreak =
        smoothstep(dripReach, Math.min(0.99, dripReach + 0.25), v) *
        smoothstep(0.45, 0.85, dripNoise);

      // Peeling paint patches revealing darker raw concrete/plaster beneath (crisp flaked edge)
      const peelField = periodicFbm(u + 0.19, v + 0.33, 6, 3);
      const peelMask = smoothstep(0.635, 0.652, peelField);
      const peelLip = smoothstep(0.620, 0.635, peelField) * (1 - peelMask);

      // Branching wall cracks
      const cwU = u + (periodicFbm(u, v, 5, 2) - 0.5) * 0.1;
      const cwV = v + (periodicFbm(u + 0.27, v + 0.61, 5, 2) - 0.5) * 0.1;
      const crA = Math.abs(periodicFbm(cwU, cwV, 4, 3) - 0.5);
      const crack = smoothstep(0.014, 0.002, crA) * smoothstep(0.42, 0.72, macroGrime);

      // Base colors (muted, weathered, realistic — dark enough for cinematic horror without hiding paths)
      const baseR = isTrim ? 54 : isDado ? 68 : 130;
      const baseG = isTrim ? 60 : isDado ? 78 : 126;
      const baseB = isTrim ? 64 : isDado ? 76 : 115;

      // Raw concrete under peeled paint
      const rawR = 72 + plasterGrain * 18;
      const rawG = 70 + plasterGrain * 17;
      const rawB = 67 + plasterGrain * 16;

      let r = baseR * (1 - peelMask) + rawR * peelMask;
      let g = baseG * (1 - peelMask) + rawG * peelMask;
      let b = baseB * (1 - peelMask) + rawB * peelMask;

      // Moisture & grime darkening + greenish-brown damp mold tint near floor/ceiling
      const moldPatch = smoothstep(0.56, 0.80, periodicFbm(u + 0.62, v + 0.14, 5, 3)) * (0.35 + baseboardGrime + ceilingDamp);
      const stainFactor = clamp01(
        macroGrime * 0.42 +
          waterStreak * 0.44 +
          baseboardGrime * 1.15 +
          ceilingDamp * 0.85 +
          peelLip * 0.52 +
          crack * 0.65 +
          moldPatch * 0.55
      );
      r = r * (1 - stainFactor * 0.60) + (24 + moldPatch * 10) * stainFactor * 0.60;
      g = g * (1 - stainFactor * 0.54) + (30 + moldPatch * 18) * stainFactor * 0.54;
      b = b * (1 - stainFactor * 0.60) + (24 + moldPatch * 6) * stainFactor * 0.60;

      // Micro plaster texture variation
      const texDelta = (plasterGrain - 0.5) * 20 + (finePits - 0.5) * 10;
      r = Math.max(16, Math.min(200, Math.round(r + texDelta)));
      g = Math.max(18, Math.min(198, Math.round(g + texDelta)));
      b = Math.max(16, Math.min(190, Math.round(b + texDelta)));

      const trimBump = isTrim ? 0.18 : 0.0;
      wHeight[py * archSize + px] = clamp01(
        0.72 + trimBump - peelMask * 0.32 + peelLip * 0.12 - crack * 0.48 + (plasterGrain - 0.5) * 0.14
      );

      // Damp streaks slightly glossier (0.48), chalky plaster/peeling areas matte (0.94)
      const roughVal = clamp01(
        0.86 - waterStreak * 0.34 - ceilingDamp * 0.22 + peelMask * 0.08 + (1 - plasterGrain) * 0.08
      );
      const rByte = Math.round(roughVal * 255);

      const idx = (py * archSize + px) * 4;
      wColorData[idx] = r;
      wColorData[idx + 1] = g;
      wColorData[idx + 2] = b;
      wColorData[idx + 3] = 255;

      wRoughData[idx] = rByte;
      wRoughData[idx + 1] = rByte;
      wRoughData[idx + 2] = rByte;
      wRoughData[idx + 3] = 255;
    }
  }
  const wNormalData = buildNormalFromHeight(wHeight, archSize, 3.0);
  const wallColor = track(makeRawDataTex(wColorData, archSize, archSize, 1, 1, maxAnisotropy, true));
  const wallNormal = track(makeRawDataTex(wNormalData, archSize, archSize, 1, 1, maxAnisotropy, false));
  const wallRough = track(makeRawDataTex(wRoughData, archSize, archSize, 1, 1, maxAnisotropy, false));

  // ---------------------------------------------------------------------------
  // 3. WEATHERED GYM MAPLE PARQUET (Color + Normal + Scuffed Lacquer Roughness)
  // ---------------------------------------------------------------------------
  const [gC, gCtx] = createCanvas(512, 512);
  gCtx.fillStyle = '#7d5b37';
  gCtx.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 16; row++) {
    const y = row * 32;
    for (let col = 0; col < 4; col++) {
      const x = (col * 128 + (row % 2) * 64) % 512;
      const v = ((row * 7 + col * 13) % 24) - 12;
      const waterDark = ((row * 3 + col * 5) % 11 === 0) ? -18 : 0;
      gCtx.fillStyle = `rgb(${132 + v + waterDark}, ${96 + Math.floor(v * 0.8) + waterDark}, ${58 + Math.floor(v * 0.5) + waterDark})`;
      gCtx.fillRect(x, y, 126, 30);
      // Subtle board grain
      gCtx.fillStyle = 'rgba(22, 14, 6, 0.14)';
      gCtx.fillRect(x + 6, y + 8, 114, 2);
      gCtx.fillRect(x + 12, y + 20, 98, 1);
    }
  }
  // Scuff & grime streaks across court floor
  const gRng = makeRng(4201);
  for (let i = 0; i < 65; i++) {
    const gx = gRng() * 512;
    const gy = gRng() * 512;
    const gr = 18 + gRng() * 48;
    const grad = gCtx.createRadialGradient(gx, gy, 2, gx, gy, gr);
    grad.addColorStop(0, 'rgba(26, 22, 16, 0.22)');
    grad.addColorStop(1, 'rgba(26, 22, 16, 0)');
    gCtx.fillStyle = grad;
    gCtx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
  }
  const gymWoodColor = track(finalizeColorTex(gC, 6, 6, maxAnisotropy));

  const gDataSize = highDetail ? 256 : 128;
  const gH = new Float32Array(gDataSize * gDataSize);
  const gR = new Uint8Array(gDataSize * gDataSize * 4);
  for (let py = 0; py < gDataSize; py++) {
    const v = py / gDataSize;
    for (let px = 0; px < gDataSize; px++) {
      const u = px / gDataSize;
      const row = Math.floor(v * 16);
      const fy = (v * 16) % 1;
      const fx = ((u * 4 + (row % 2) * 0.5) % 1);
      const seam = 1 - smoothstep(0.015, 0.04, Math.min(fx, 1 - fx, fy, 1 - fy));
      const wear = periodicFbm(u, v, 5, 2);
      gH[py * gDataSize + px] = clamp01(0.8 - seam * 0.5 + (wear - 0.5) * 0.12);
      const rough = clamp01(0.24 + wear * 0.34 + seam * 0.45);
      const rb = Math.round(rough * 255);
      const idx = (py * gDataSize + px) * 4;
      gR[idx] = rb;
      gR[idx + 1] = rb;
      gR[idx + 2] = rb;
      gR[idx + 3] = 255;
    }
  }
  const gymWoodNormal = track(makeRawDataTex(buildNormalFromHeight(gH, gDataSize, 2.4), gDataSize, gDataSize, 6, 6, maxAnisotropy, false));
  const gymWoodRough = track(makeRawDataTex(gR, gDataSize, gDataSize, 6, 6, maxAnisotropy, false));

  // ---------------------------------------------------------------------------
  // 4. WEATHERED OAK WOOD (Classroom Doors, Desks, Bookshelves)
  // ---------------------------------------------------------------------------
  const [oC, oCtx] = createCanvas(256, 256);
  oCtx.fillStyle = '#68472b';
  oCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const delta = Math.sin(y * 0.14) * 11 + ((y * 17) % 10);
    oCtx.fillStyle = `rgb(${102 + delta}, ${70 + delta * 0.7}, ${42 + delta * 0.45})`;
    oCtx.fillRect(0, y, 256, 2);
  }
  // Scratches, aged varnish stains, and bottom water darkening
  const oRng = makeRng(881);
  for (let i = 0; i < 45; i++) {
    oCtx.strokeStyle = i % 3 === 0 ? 'rgba(20, 12, 6, 0.32)' : 'rgba(155, 118, 82, 0.16)';
    oCtx.lineWidth = 1 + (i % 2);
    oCtx.beginPath();
    const sx = oRng() * 256;
    const sy = oRng() * 256;
    oCtx.moveTo(sx, sy);
    oCtx.lineTo(sx + (oRng() - 0.5) * 45, sy + (oRng() - 0.5) * 28);
    oCtx.stroke();
  }
  const oakColor = track(finalizeColorTex(oC, 1, 1, maxAnisotropy));

  const oH = new Float32Array(128 * 128);
  for (let py = 0; py < 128; py++) {
    const v = py / 128;
    for (let px = 0; px < 128; px++) {
      const u = px / 128;
      oH[py * 128 + px] = clamp01(0.5 + Math.sin(v * 48 + periodicNoise(u, v, 8) * 3) * 0.25);
    }
  }
  const oakNormal = track(makeRawDataTex(buildNormalFromHeight(oH, 128, 1.8), 128, 128, 1, 1, maxAnisotropy, false));

  // ---------------------------------------------------------------------------
  // 5. AGED CAST CONCRETE (Ceilings, Pillars, Stairwells)
  // ---------------------------------------------------------------------------
  const cSize = highDetail ? 256 : 128;
  const cHeight = new Float32Array(cSize * cSize);
  const cColorData = new Uint8Array(cSize * cSize * 4);
  const cRoughData = new Uint8Array(cSize * cSize * 4);
  for (let py = 0; py < cSize; py++) {
    const v = py / cSize;
    for (let px = 0; px < cSize; px++) {
      const u = px / cSize;
      const fbm = periodicFbm(u, v, 6, 3);
      const pit = periodicNoise(u, v, 32);
      const damp = smoothstep(0.54, 0.78, periodicFbm(u + 0.3, v + 0.7, 3, 2));
      const crackLine = Math.abs(periodicFbm(u * 1.3, v * 1.3, 4, 3) - 0.5);
      const crack = smoothstep(0.015, 0.002, crackLine);

      const shade = Math.max(28, Math.min(165, Math.round(92 + (fbm - 0.5) * 34 + (pit - 0.5) * 14 - damp * 24 - crack * 34)));
      cHeight[py * cSize + px] = clamp01(0.65 + (pit - 0.5) * 0.25 + (fbm - 0.5) * 0.2 - crack * 0.45);
      const rb = Math.round(clamp01(0.88 - damp * 0.24 + crack * 0.1) * 255);

      const idx = (py * cSize + px) * 4;
      cColorData[idx] = shade;
      cColorData[idx + 1] = Math.min(255, shade + (damp > 0.3 ? 3 : 1));
      cColorData[idx + 2] = Math.min(255, shade + 4);
      cColorData[idx + 3] = 255;
      cRoughData[idx] = rb;
      cRoughData[idx + 1] = rb;
      cRoughData[idx + 2] = rb;
      cRoughData[idx + 3] = 255;
    }
  }
  const concreteColor = track(makeRawDataTex(cColorData, cSize, cSize, 2, 2, maxAnisotropy, true));
  const concreteNormal = track(makeRawDataTex(buildNormalFromHeight(cHeight, cSize, 2.8), cSize, cSize, 2, 2, maxAnisotropy, false));
  const concreteRough = track(makeRawDataTex(cRoughData, cSize, cSize, 2, 2, maxAnisotropy, false));

  // ---------------------------------------------------------------------------
  // 6. MOSSY COURTYARD STONE PAVERS (Color + Normal)
  // ---------------------------------------------------------------------------
  const csSize = highDetail ? 512 : 256;
  const csHeight = new Float32Array(csSize * csSize);
  const csColorData = new Uint8Array(csSize * csSize * 4);
  for (let py = 0; py < csSize; py++) {
    const v = py / csSize;
    for (let px = 0; px < csSize; px++) {
      const u = px / csSize;
      const gx = (u * 6) % 1;
      const gy = (v * 6) % 1;
      const cellHash = hash2(Math.floor(u * 6), Math.floor(v * 6), 6);
      const mortar = 1 - smoothstep(0.02, 0.055, Math.min(gx, 1 - gx, gy, 1 - gy));
      const grain = periodicFbm(u, v, 12, 3);
      const mossPatch = smoothstep(0.42, 0.72, periodicFbm(u + 0.15, v + 0.45, 5, 3)) * (0.35 + mortar * 0.65);

      const base = 92 + (cellHash - 0.5) * 26 + (grain - 0.5) * 20 - mortar * 42;
      const r = Math.max(20, Math.min(180, Math.round(base * (1 - mossPatch) + 46 * mossPatch)));
      const g = Math.max(24, Math.min(185, Math.round((base + 3) * (1 - mossPatch) + 76 * mossPatch)));
      const b = Math.max(20, Math.min(180, Math.round((base + 5) * (1 - mossPatch) + 38 * mossPatch)));

      csHeight[py * csSize + px] = clamp01(0.78 - mortar * 0.52 + (grain - 0.5) * 0.18 + mossPatch * 0.08);
      const idx = (py * csSize + px) * 4;
      csColorData[idx] = r;
      csColorData[idx + 1] = g;
      csColorData[idx + 2] = b;
      csColorData[idx + 3] = 255;
    }
  }
  const courtyardStoneColor = track(makeRawDataTex(csColorData, csSize, csSize, 4, 4, maxAnisotropy, true));
  const courtyardStoneNormal = track(makeRawDataTex(buildNormalFromHeight(csHeight, csSize, 3.0), csSize, csSize, 4, 4, maxAnisotropy, false));

  // ---------------------------------------------------------------------------
  // 6b. WATER-STAINED ACOUSTIC CEILING TILE PANEL
  // ---------------------------------------------------------------------------
  const [ctC, ctCtx] = createCanvas(256, 256);
  ctCtx.fillStyle = '#9b988e';
  ctCtx.fillRect(0, 0, 256, 256);
  // Acoustic pinholes
  for (let i = 0; i < 1400; i++) {
    const px = (i * 59) % 256;
    const py = (i * 113) % 256;
    ctCtx.fillStyle = i % 3 === 0 ? 'rgba(30,28,24,0.34)' : 'rgba(60,56,48,0.18)';
    ctCtx.fillRect(px, py, 2, 2);
  }
  // Brownish-amber water damage ring
  const ctGrad = ctCtx.createRadialGradient(148, 112, 12, 148, 112, 92);
  ctGrad.addColorStop(0.0, 'rgba(72, 58, 38, 0.55)');
  ctGrad.addColorStop(0.75, 'rgba(66, 52, 34, 0.35)');
  ctGrad.addColorStop(0.92, 'rgba(42, 32, 20, 0.58)');
  ctGrad.addColorStop(1.0, 'rgba(42, 32, 20, 0.0)');
  ctCtx.fillStyle = ctGrad;
  ctCtx.fillRect(0, 0, 256, 256);
  ctCtx.strokeStyle = '#4e545c';
  ctCtx.lineWidth = 6;
  ctCtx.strokeRect(3, 3, 250, 250);
  const ceilingTileColor = track(finalizeColorTex(ctC, 1, 1, maxAnisotropy));

  const ctH = new Float32Array(128 * 128);
  for (let py = 0; py < 128; py++) {
    for (let px = 0; px < 128; px++) {
      const n = periodicNoise(px / 128, py / 128, 32);
      ctH[py * 128 + px] = clamp01(0.6 + (n - 0.5) * 0.45);
    }
  }
  const ceilingTileNormal = track(makeRawDataTex(buildNormalFromHeight(ctH, 128, 2.0), 128, 128, 1, 1, maxAnisotropy, false));

  // ---------------------------------------------------------------------------
  // 6c. REALISTIC 3D IVY LEAF SPRITE (Lobed Alpha Cutout + Veins + Normal/Rough)
  // ---------------------------------------------------------------------------
  const leafSize = highDetail ? 256 : 128;
  const [ilC, ilCtx] = createCanvas(leafSize, leafSize);
  const [ilR, ilRCtx] = createCanvas(leafSize, leafSize);
  const s = leafSize / 256;

  ilCtx.clearRect(0, 0, leafSize, leafSize);
  ilRCtx.fillStyle = '#a0a0a0';
  ilRCtx.fillRect(0, 0, leafSize, leafSize);

  const drawIvyOutline = (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    // Realistic 5-lobed Hedera helix (English Ivy) silhouette
    ctx.moveTo(128 * s, 238 * s);
    ctx.bezierCurveTo(96 * s, 232 * s, 44 * s, 218 * s, 26 * s, 178 * s); // lower left lobe
    ctx.bezierCurveTo(40 * s, 162 * s, 58 * s, 152 * s, 52 * s, 144 * s); // left notch
    ctx.bezierCurveTo(22 * s, 126 * s, 16 * s, 94 * s, 32 * s, 68 * s); // mid left lobe
    ctx.bezierCurveTo(58 * s, 74 * s, 80 * s, 82 * s, 88 * s, 72 * s); // upper left notch
    ctx.bezierCurveTo(92 * s, 44 * s, 112 * s, 16 * s, 128 * s, 10 * s); // central apex tip
    ctx.bezierCurveTo(144 * s, 16 * s, 164 * s, 44 * s, 168 * s, 72 * s); // upper right notch
    ctx.bezierCurveTo(176 * s, 82 * s, 198 * s, 74 * s, 224 * s, 68 * s); // mid right lobe
    ctx.bezierCurveTo(240 * s, 94 * s, 234 * s, 126 * s, 204 * s, 144 * s); // right notch
    ctx.bezierCurveTo(198 * s, 152 * s, 216 * s, 162 * s, 230 * s, 178 * s); // lower right lobe
    ctx.bezierCurveTo(212 * s, 218 * s, 160 * s, 232 * s, 128 * s, 238 * s);
    ctx.closePath();
  };

  drawIvyOutline(ilCtx);
  const leafGrad = ilCtx.createRadialGradient(128 * s, 130 * s, 14 * s, 128 * s, 130 * s, 115 * s);
  leafGrad.addColorStop(0.0, '#4d7a3e');
  leafGrad.addColorStop(0.55, '#355c2b');
  leafGrad.addColorStop(0.88, '#264420');
  leafGrad.addColorStop(1.0, '#1e3519');
  ilCtx.fillStyle = leafGrad;
  ilCtx.fill();

  // Organic mottled chlorophyll patches
  const lRng = makeRng(701);
  ilCtx.save();
  drawIvyOutline(ilCtx);
  ilCtx.clip();
  for (let i = 0; i < 36; i++) {
    const lx = lRng() * leafSize;
    const ly = lRng() * leafSize;
    const lr = (8 + lRng() * 20) * s;
    ilCtx.fillStyle = i % 2 === 0 ? 'rgba(88, 128, 62, 0.16)' : 'rgba(18, 34, 15, 0.18)';
    ilCtx.beginPath();
    ilCtx.arc(lx, ly, lr, 0, Math.PI * 2);
    ilCtx.fill();
  }
  // Crisp pale-olive branching veins
  const veins: Array<[number, number, number, number, number]> = [
    [128, 236, 128, 18, 3.2],
    [128, 200, 40, 176, 2.2],
    [128, 200, 216, 176, 2.2],
    [128, 165, 38, 82, 2.4],
    [128, 165, 218, 82, 2.4],
    [128, 115, 84, 70, 1.5],
    [128, 115, 172, 70, 1.5],
    [128, 80, 104, 42, 1.2],
    [128, 80, 152, 42, 1.2],
  ];
  for (const [x1, y1, x2, y2, w] of veins) {
    ilCtx.strokeStyle = 'rgba(145, 178, 108, 0.62)';
    ilCtx.lineWidth = w * s;
    ilCtx.lineCap = 'round';
    ilCtx.beginPath();
    ilCtx.moveTo(x1 * s, y1 * s);
    ilCtx.lineTo(x2 * s, y2 * s);
    ilCtx.stroke();
  }
  ilCtx.restore();

  // Waxy cuticle roughness (glossy center, matte dusty edges)
  drawIvyOutline(ilRCtx);
  const rLeafGrad = ilRCtx.createRadialGradient(128 * s, 130 * s, 10 * s, 128 * s, 130 * s, 118 * s);
  rLeafGrad.addColorStop(0.0, '#626262');
  rLeafGrad.addColorStop(0.7, '#7e7e7e');
  rLeafGrad.addColorStop(1.0, '#a6a6a6');
  ilRCtx.fillStyle = rLeafGrad;
  ilRCtx.fill();

  const ivyLeafColor = track(finalizeColorTex(ilC, 1, 1, maxAnisotropy));
  ivyLeafColor.wrapS = THREE.ClampToEdgeWrapping;
  ivyLeafColor.wrapT = THREE.ClampToEdgeWrapping;
  const ivyLeafRough = track(finalizeDataTex(ilR, 1, 1, maxAnisotropy));
  ivyLeafRough.wrapS = THREE.ClampToEdgeWrapping;
  ivyLeafRough.wrapT = THREE.ClampToEdgeWrapping;

  const ilH = new Float32Array(128 * 128);
  for (let py = 0; py < 128; py++) {
    for (let px = 0; px < 128; px++) {
      const dx = (px - 64) / 64;
      const dy = (py - 64) / 64;
      const midrib = Math.exp(-dx * dx * 85) * 0.35;
      const ridge = Math.sin(dy * 18 + Math.abs(dx) * 14) * 0.12;
      ilH[py * 128 + px] = clamp01(0.5 + midrib + ridge);
    }
  }
  const ivyLeafNormal = track(makeRawDataTex(buildNormalFromHeight(ilH, 128, 1.9), 128, 128, 1, 1, maxAnisotropy, false));

  // ---------------------------------------------------------------------------
  // 6d. WOODY VINE BARK & DAMP MOSS TEXTURES
  // ---------------------------------------------------------------------------
  const vbH = new Float32Array(128 * 128);
  const vbColor = new Uint8Array(128 * 128 * 4);
  const mossData = new Uint8Array(128 * 128 * 4);
  for (let py = 0; py < 128; py++) {
    const v = py / 128;
    for (let px = 0; px < 128; px++) {
      const u = px / 128;
      const fiber = periodicNoise(u * 2, v * 0.25, 24);
      const mossMix = smoothstep(0.55, 0.8, periodicFbm(u, v, 6, 2));
      vbH[py * 128 + px] = clamp01(0.45 + fiber * 0.45);
      const idx = (py * 128 + px) * 4;
      vbColor[idx] = Math.round((56 + fiber * 34) * (1 - mossMix * 0.5) + 42 * mossMix * 0.5);
      vbColor[idx + 1] = Math.round((46 + fiber * 28) * (1 - mossMix * 0.5) + 74 * mossMix * 0.5);
      vbColor[idx + 2] = Math.round((32 + fiber * 20) * (1 - mossMix * 0.5) + 30 * mossMix * 0.5);
      vbColor[idx + 3] = 255;

      const mf = periodicFbm(u, v, 14, 3);
      mossData[idx] = Math.round(30 + mf * 34);
      mossData[idx + 1] = Math.round(58 + mf * 52);
      mossData[idx + 2] = Math.round(26 + mf * 26);
      mossData[idx + 3] = 255;
    }
  }
  const vineBarkColor = track(makeRawDataTex(vbColor, 128, 128, 1, 4, maxAnisotropy, true));
  const vineBarkNormal = track(makeRawDataTex(buildNormalFromHeight(vbH, 128, 2.4), 128, 128, 1, 4, maxAnisotropy, false));
  const mossColor = track(makeRawDataTex(mossData, 128, 128, 2, 2, maxAnisotropy, true));

  // ---------------------------------------------------------------------------
  // 6e. HORROR WALL DRAWINGS & SCRATCHED MESSAGES ATLAS (4x2 = 8 Cells, 1024x512)
  // ---------------------------------------------------------------------------
  const [grC, grCtx] = createCanvas(1024, 512);
  grCtx.clearRect(0, 0, 1024, 512);

  const scratchText = (
    ctx: CanvasRenderingContext2D,
    text: string,
    cx: number,
    cy: number,
    scale: number,
    color: string,
    seed: number
  ) => {
    const rng = makeRng(seed);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Simple jittered hand-scratched stroke glyphs for authentic horror wall writing
    const glyphs: Record<string, Array<[number, number, number, number]>> = {
      A: [[0, 1, 0.5, 0], [0.5, 0, 1, 1], [0.2, 0.62, 0.8, 0.62]],
      B: [[0, 0, 0, 1], [0, 0, 0.75, 0.2], [0.75, 0.2, 0, 0.5], [0, 0.5, 0.8, 0.75], [0.8, 0.75, 0, 1]],
      C: [[0.85, 0.15, 0.2, 0.1], [0.2, 0.1, 0.05, 0.5], [0.05, 0.5, 0.2, 0.9], [0.2, 0.9, 0.85, 0.85]],
      D: [[0, 0, 0, 1], [0, 0, 0.78, 0.28], [0.78, 0.28, 0.78, 0.72], [0.78, 0.72, 0, 1]],
      E: [[0.8, 0, 0, 0], [0, 0, 0, 1], [0, 0.5, 0.65, 0.5], [0, 1, 0.82, 1]],
      F: [[0.82, 0, 0, 0], [0, 0, 0, 1], [0, 0.48, 0.68, 0.48]],
      G: [[0.85, 0.16, 0.22, 0.08], [0.22, 0.08, 0.05, 0.5], [0.05, 0.5, 0.22, 0.92], [0.22, 0.92, 0.85, 0.85], [0.85, 0.85, 0.85, 0.52], [0.48, 0.52, 0.85, 0.52]],
      H: [[0, 0, 0, 1], [0.85, 0, 0.85, 1], [0, 0.5, 0.85, 0.5]],
      I: [[0.2, 0, 0.7, 0], [0.45, 0, 0.45, 1], [0.2, 1, 0.7, 1]],
      K: [[0, 0, 0, 1], [0.8, 0, 0, 0.55], [0.15, 0.48, 0.85, 1]],
      L: [[0, 0, 0, 1], [0, 1, 0.8, 1]],
      M: [[0, 1, 0, 0], [0, 0, 0.45, 0.56], [0.45, 0.56, 0.9, 0], [0.9, 0, 0.9, 1]],
      N: [[0, 1, 0, 0], [0, 0, 0.85, 1], [0.85, 1, 0.85, 0]],
      O: [[0.45, 0, 0.05, 0.3], [0.05, 0.3, 0.05, 0.7], [0.05, 0.7, 0.45, 1], [0.45, 1, 0.85, 0.7], [0.85, 0.7, 0.85, 0.3], [0.85, 0.3, 0.45, 0]],
      P: [[0, 0, 0, 1], [0, 0, 0.8, 0.15], [0.8, 0.15, 0.8, 0.45], [0.8, 0.45, 0, 0.55]],
      R: [[0, 0, 0, 1], [0, 0, 0.8, 0.18], [0.8, 0.18, 0, 0.52], [0.2, 0.5, 0.85, 1]],
      S: [[0.8, 0.12, 0.15, 0.1], [0.15, 0.1, 0.1, 0.48], [0.1, 0.48, 0.8, 0.54], [0.8, 0.54, 0.8, 0.9], [0.8, 0.9, 0.1, 0.92]],
      T: [[0, 0, 0.9, 0], [0.45, 0, 0.45, 1]],
      U: [[0, 0, 0, 0.8], [0, 0.8, 0.42, 1], [0.42, 1, 0.84, 0.8], [0.84, 0.8, 0.84, 0]],
      V: [[0, 0, 0.45, 1], [0.45, 1, 0.9, 0]],
      W: [[0, 0, 0.2, 1], [0.2, 1, 0.45, 0.4], [0.45, 0.4, 0.7, 1], [0.7, 1, 0.9, 0]],
      Y: [[0, 0, 0.45, 0.52], [0.9, 0, 0.45, 0.52], [0.45, 0.52, 0.45, 1]],
      '2': [[0.1, 0.18, 0.45, 0.05], [0.45, 0.05, 0.82, 0.22], [0.82, 0.22, 0.1, 0.96], [0.1, 0.96, 0.86, 0.96]],
      '3': [[0.1, 0.08, 0.8, 0.15], [0.8, 0.15, 0.25, 0.5], [0.25, 0.5, 0.85, 0.75], [0.85, 0.75, 0.1, 0.95]],
      '?': [[0.15, 0.2, 0.48, 0.04], [0.48, 0.04, 0.82, 0.24], [0.82, 0.24, 0.46, 0.56], [0.46, 0.56, 0.46, 0.74], [0.46, 0.9, 0.46, 0.98]],
      '!': [[0.45, 0, 0.45, 0.68], [0.45, 0.88, 0.45, 0.96]],
      "'": [[0.45, 0, 0.35, 0.24]],
      ' ': [],
    };
    const charW = 14 * scale;
    const charH = 22 * scale;
    const totalW = text.length * charW;
    let cursorX = cx - totalW * 0.5;
    for (const ch of text) {
      const segs = glyphs[ch] ?? [];
      const yJit = (rng() - 0.5) * 3.5 * scale;
      for (const [x1, y1, x2, y2] of segs) {
        for (let pass = 0; pass < 2; pass++) {
          ctx.lineWidth = (pass === 0 ? 2.1 : 1.1) * scale;
          ctx.beginPath();
          ctx.moveTo(
            cursorX + x1 * charW * 0.78 + (rng() - 0.5) * 2.2 * scale,
            cy - charH * 0.5 + y1 * charH + yJit + (rng() - 0.5) * 2.2 * scale
          );
          ctx.lineTo(
            cursorX + x2 * charW * 0.78 + (rng() - 0.5) * 2.2 * scale,
            cy - charH * 0.5 + y2 * charH + yJit + (rng() - 0.5) * 2.2 * scale
          );
          ctx.stroke();
        }
      }
      cursorX += charW;
    }
    ctx.restore();
  };

  const drawJitterCircle = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    color: string,
    lw: number,
    seed: number
  ) => {
    const rng = makeRng(seed);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const rr = r + (rng() - 0.5) * (r * 0.14);
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };

  // Cell (0, 0): Coiled Serpent Sigil + Watching Eyes + Tally Marks
  {
    const ox = 0, oy = 0;
    const rng = makeRng(101);
    grCtx.strokeStyle = 'rgba(26, 22, 20, 0.82)';
    grCtx.lineWidth = 4;
    grCtx.beginPath();
    for (let t = 0; t < 56; t++) {
      const u = t / 55;
      const ang = u * Math.PI * 5.2;
      const rad = 14 + u * 86;
      const px = ox + 128 + Math.cos(ang) * rad + (rng() - 0.5) * 3;
      const py = oy + 128 + Math.sin(ang) * rad * 0.78 + (rng() - 0.5) * 3;
      if (t === 0) grCtx.moveTo(px, py);
      else grCtx.lineTo(px, py);
    }
    grCtx.stroke();
    // Glowing-less dark-red slit eyes sketched inside coil
    drawJitterCircle(grCtx, ox + 114, oy + 122, 11, 'rgba(115, 18, 18, 0.85)', 3, 102);
    drawJitterCircle(grCtx, ox + 142, oy + 122, 11, 'rgba(115, 18, 18, 0.85)', 3, 103);
    // Tally marks
    grCtx.strokeStyle = 'rgba(32, 28, 25, 0.75)';
    grCtx.lineWidth = 2.5;
    for (let g = 0; g < 3; g++) {
      const bx = ox + 34 + g * 36;
      for (let m = 0; m < 4; m++) {
        grCtx.beginPath();
        grCtx.moveTo(bx + m * 6, oy + 206);
        grCtx.lineTo(bx + m * 6 + 2, oy + 234);
        grCtx.stroke();
      }
      grCtx.beginPath();
      grCtx.moveTo(bx - 3, oy + 228);
      grCtx.lineTo(bx + 24, oy + 210);
      grCtx.stroke();
    }
  }

  // Cell (1, 0): Scratched Message "IT HEARS YOU" + Jagged Scratch Gouges
  {
    const ox = 256, oy = 0;
    const rng = makeRng(202);
    scratchText(grCtx, 'IT HEARS', ox + 128, oy + 78, 1.05, 'rgba(22, 18, 16, 0.85)', 203);
    scratchText(grCtx, 'YOUR STEPS!', ox + 128, oy + 120, 1.0, 'rgba(105, 16, 16, 0.88)', 204);
    // Deep claw-like scratches under message
    grCtx.strokeStyle = 'rgba(220, 214, 200, 0.48)';
    grCtx.lineWidth = 2.2;
    for (let sIdx = 0; sIdx < 5; sIdx++) {
      grCtx.beginPath();
      const y0 = oy + 158 + sIdx * 11;
      grCtx.moveTo(ox + 38 + rng() * 14, y0);
      grCtx.lineTo(ox + 210 + rng() * 14, y0 + 24 + rng() * 8);
      grCtx.stroke();
    }
  }

  // Cell (2, 0): Unusual Creepy Hollow-Eyed Faces + "DONT LOOK"
  {
    const ox = 512, oy = 0;
    const faces: Array<[number, number, number]> = [[96, 108, 42], [174, 134, 34], [64, 178, 24]];
    faces.forEach(([fx, fy, fr], idx) => {
      drawJitterCircle(grCtx, ox + fx, oy + fy, fr, 'rgba(20, 18, 18, 0.82)', 3.2, 300 + idx);
      drawJitterCircle(grCtx, ox + fx - fr * 0.34, oy + fy - fr * 0.16, fr * 0.18, 'rgba(18, 15, 15, 0.9)', 3.5, 310 + idx);
      drawJitterCircle(grCtx, ox + fx + fr * 0.34, oy + fy - fr * 0.16, fr * 0.18, 'rgba(18, 15, 15, 0.9)', 3.5, 320 + idx);
      grCtx.strokeStyle = 'rgba(22, 16, 16, 0.88)';
      grCtx.lineWidth = 3;
      grCtx.beginPath();
      grCtx.ellipse(ox + fx, oy + fy + fr * 0.42, fr * 0.22, fr * 0.32, 0, 0, Math.PI * 2);
      grCtx.stroke();
    });
    scratchText(grCtx, 'DONT LOOK', ox + 132, oy + 224, 0.95, 'rgba(98, 14, 14, 0.86)', 340);
  }

  // Cell (3, 0): Mysterious Geometric Ward & Key Symbols
  {
    const ox = 768, oy = 0;
    drawJitterCircle(grCtx, ox + 128, oy + 118, 82, 'rgba(24, 22, 20, 0.82)', 3.2, 401);
    drawJitterCircle(grCtx, ox + 128, oy + 118, 56, 'rgba(98, 20, 18, 0.78)', 2.4, 402);
    // Inscribed occult triangle + inner diamond
    grCtx.strokeStyle = 'rgba(24, 22, 20, 0.82)';
    grCtx.lineWidth = 3;
    grCtx.beginPath();
    grCtx.moveTo(ox + 128, oy + 38);
    grCtx.lineTo(ox + 58, oy + 162);
    grCtx.lineTo(ox + 198, oy + 162);
    grCtx.closePath();
    grCtx.stroke();
    grCtx.beginPath();
    grCtx.moveTo(ox + 128, oy + 198);
    grCtx.lineTo(ox + 68, oy + 76);
    grCtx.lineTo(ox + 188, oy + 76);
    grCtx.closePath();
    grCtx.stroke();
    scratchText(grCtx, 'I  II  III', ox + 128, oy + 228, 1.0, 'rgba(110, 18, 18, 0.86)', 409);
  }

  // Cell (0, 1): Student Chalk/Charcoal Warning "HIDE IN LOCKERS!" (weathered, scratched into concrete/plaster)
  {
    const ox = 0, oy = 256;
    const rng = makeRng(509);
    // Faint smudged soot halo behind frantic chalk/charcoal strokes
    const smG = grCtx.createRadialGradient(ox + 128, oy + 135, 16, ox + 128, oy + 135, 118);
    smG.addColorStop(0, 'rgba(18, 16, 14, 0.28)');
    smG.addColorStop(1, 'rgba(18, 16, 14, 0)');
    grCtx.fillStyle = smG;
    grCtx.fillRect(ox, oy, 256, 256);

    scratchText(grCtx, 'HIDE IN', ox + 128, oy + 68, 1.12, 'rgba(202, 186, 152, 0.82)', 501);
    scratchText(grCtx, 'LOCKERS!', ox + 128, oy + 112, 1.12, 'rgba(210, 168, 118, 0.86)', 502);
    // Weathered chalk/paint locker box & stick figure huddled inside
    grCtx.strokeStyle = 'rgba(196, 182, 152, 0.72)';
    grCtx.lineWidth = 2.8;
    grCtx.strokeRect(ox + 92, oy + 140, 72, 92);
    grCtx.beginPath();
    grCtx.moveTo(ox + 128, oy + 140);
    grCtx.lineTo(ox + 128, oy + 232);
    grCtx.moveTo(ox + 102, oy + 154);
    grCtx.lineTo(ox + 120, oy + 154);
    grCtx.moveTo(ox + 102, oy + 162);
    grCtx.lineTo(ox + 120, oy + 162);
    grCtx.stroke();
    drawJitterCircle(grCtx, ox + 111, oy + 178, 8.5, 'rgba(205, 174, 130, 0.78)', 2.1, 505);
    // Subtle drip smudges under warning
    grCtx.strokeStyle = 'rgba(140, 108, 72, 0.34)';
    grCtx.lineWidth = 2.0;
    for (let s = 0; s < 5; s++) {
      const sx = ox + 58 + s * 34 + (rng() - 0.5) * 8;
      grCtx.beginPath();
      grCtx.moveTo(sx, oy + 122);
      grCtx.lineTo(sx + (rng() - 0.5) * 3, oy + 138 + rng() * 14);
      grCtx.stroke();
    }
  }

  // Cell (1, 1): Student Drawing of Giant Serpent + "IT LIVES BELOW"
  {
    const ox = 256, oy = 256;
    const rng = makeRng(601);
    grCtx.strokeStyle = 'rgba(18, 16, 16, 0.88)';
    grCtx.lineWidth = 5;
    grCtx.beginPath();
    grCtx.moveTo(ox + 32, oy + 182);
    grCtx.bezierCurveTo(ox + 78, oy + 196, ox + 96, oy + 112, ox + 132, oy + 148);
    grCtx.bezierCurveTo(ox + 166, oy + 182, ox + 168, oy + 58, ox + 196, oy + 62);
    grCtx.stroke();
    // Fangs & horns sketched on head
    grCtx.lineWidth = 3;
    grCtx.beginPath();
    grCtx.moveTo(ox + 188, oy + 54);
    grCtx.lineTo(ox + 174, oy + 32);
    grCtx.moveTo(ox + 202, oy + 52);
    grCtx.lineTo(ox + 214, oy + 30);
    grCtx.moveTo(ox + 196, oy + 62);
    grCtx.lineTo(ox + 224, oy + 76);
    grCtx.moveTo(ox + 196, oy + 74);
    grCtx.lineTo(ox + 220, oy + 92);
    grCtx.stroke();
    // Frantic tiny student stick figures running
    for (let k = 0; k < 2; k++) {
      const sx = ox + 52 + k * 34 + (rng() - 0.5) * 4;
      const sy = oy + 132;
      drawJitterCircle(grCtx, sx, sy, 6, 'rgba(25, 22, 22, 0.8)', 2, 610 + k);
      grCtx.beginPath();
      grCtx.moveTo(sx, sy + 6);
      grCtx.lineTo(sx, sy + 24);
      grCtx.moveTo(sx - 8, sy + 16);
      grCtx.lineTo(sx + 8, sy + 12);
      grCtx.moveTo(sx, sy + 24);
      grCtx.lineTo(sx - 6, sy + 36);
      grCtx.moveTo(sx, sy + 24);
      grCtx.lineTo(sx + 7, sy + 36);
      grCtx.stroke();
    }
    scratchText(grCtx, 'IT LIVES', ox + 128, oy + 208, 0.92, 'rgba(105, 15, 15, 0.88)', 620);
    scratchText(grCtx, 'BELOW', ox + 128, oy + 236, 0.92, 'rgba(105, 15, 15, 0.88)', 621);
  }

  // Cell (2, 1): Concentric Geometric Spirals & Watching Eye
  {
    const ox = 512, oy = 256;
    for (let r = 22; r <= 94; r += 18) {
      drawJitterCircle(grCtx, ox + 128, oy + 128, r, 'rgba(22, 20, 20, 0.78)', 2.6, 700 + r);
    }
    grCtx.strokeStyle = 'rgba(105, 16, 16, 0.84)';
    grCtx.lineWidth = 3.2;
    grCtx.beginPath();
    grCtx.moveTo(ox + 48, oy + 128);
    grCtx.quadraticCurveTo(ox + 128, oy + 72, ox + 208, oy + 128);
    grCtx.quadraticCurveTo(ox + 128, oy + 184, ox + 48, oy + 128);
    grCtx.stroke();
    grCtx.beginPath();
    grCtx.ellipse(ox + 128, oy + 128, 7, 26, 0, 0, Math.PI * 2);
    grCtx.fillStyle = 'rgba(105, 16, 16, 0.84)';
    grCtx.fill();
  }

  // Cell (3, 1): "3 KEYS TO ESCAPE" + Smudged Hand Streaks
  {
    const ox = 768, oy = 256;
    const rng = makeRng(801);
    scratchText(grCtx, '3 KEYS', ox + 128, oy + 68, 1.12, 'rgba(206, 198, 178, 0.78)', 802);
    scratchText(grCtx, 'TO ESCAPE', ox + 128, oy + 110, 0.98, 'rgba(206, 198, 178, 0.78)', 803);
    scratchText(grCtx, 'STAY QUIET', ox + 128, oy + 178, 0.95, 'rgba(108, 16, 16, 0.88)', 804);
    // Smudged vertical drip streaks
    grCtx.strokeStyle = 'rgba(84, 14, 14, 0.56)';
    grCtx.lineWidth = 4;
    for (let d = 0; d < 6; d++) {
      const dx = ox + 56 + d * 28 + (rng() - 0.5) * 6;
      grCtx.beginPath();
      grCtx.moveTo(dx, oy + 196);
      grCtx.lineTo(dx + (rng() - 0.5) * 4, oy + 225 + rng() * 20);
      grCtx.stroke();
    }
  }

  // Fine plaster-peeling erosion speckles across entire atlas so wall markings look physically weathered into paint
  {
    const wearRng = makeRng(9182);
    grCtx.save();
    grCtx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 650; i++) {
      const wx = wearRng() * 1024;
      const wy = wearRng() * 512;
      const rad = 0.8 + wearRng() * 2.4;
      grCtx.fillStyle = `rgba(0,0,0,${(0.25 + wearRng() * 0.45).toFixed(2)})`;
      grCtx.beginPath();
      grCtx.arc(wx, wy, rad, 0, Math.PI * 2);
      grCtx.fill();
    }
    grCtx.restore();
  }

  const horrorGraffitiAtlas = track(finalizeColorTex(grC, 1, 1, maxAnisotropy));
  horrorGraffitiAtlas.wrapS = THREE.ClampToEdgeWrapping;
  horrorGraffitiAtlas.wrapT = THREE.ClampToEdgeWrapping;

  // 6e-2. SECOND HORROR WALL GRAFFITI ATLAS (4 columns x 2 rows = 8 extra distressing phrases & marks)
  const [gr2C, gr2Ctx] = createCanvas(1024, 512);
  gr2Ctx.clearRect(0, 0, 1024, 512);

  const drawHandprint = (ctx: CanvasRenderingContext2D, hx: number, hy: number, sc: number, seed: number) => {
    const rng = makeRng(seed);
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate((rng() - 0.5) * 0.35);
    ctx.fillStyle = 'rgba(92, 12, 12, 0.76)';
    ctx.beginPath();
    ctx.ellipse(0, 8 * sc, 20 * sc, 24 * sc, 0, 0, Math.PI * 2);
    ctx.fill();
    const fingers: Array<[number, number, number]> = [
      [-18, -22, -0.25],
      [-7, -34, -0.08],
      [5, -36, 0.04],
      [17, -28, 0.2],
      [25, 6, 0.65],
    ];
    for (const [fx, fy, ang] of fingers) {
      ctx.save();
      ctx.translate(fx * sc, fy * sc);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.ellipse(0, 0, 4.4 * sc, 16 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(74, 10, 10, 0.58)';
    ctx.lineWidth = 3.2 * sc;
    for (let d = 0; d < 4; d++) {
      const dx = (-12 + d * 8) * sc;
      ctx.beginPath();
      ctx.moveTo(dx, 26 * sc);
      ctx.lineTo(dx + (rng() - 0.5) * 4, (54 + rng() * 28) * sc);
      ctx.stroke();
    }
    ctx.restore();
  };

  // (0,0): NO ESCAPE + bloody handprint
  {
    const ox = 0, oy = 0;
    scratchText(gr2Ctx, 'NO ESCAPE', ox + 128, oy + 78, 1.05, 'rgba(116, 16, 16, 0.90)', 1101);
    drawHandprint(gr2Ctx, ox + 128, oy + 166, 0.95, 1102);
  }
  // (1,0): RUN FASTER + claw slashes
  {
    const ox = 256, oy = 0;
    const rng = makeRng(1201);
    scratchText(gr2Ctx, 'RUN FASTER', ox + 128, oy + 82, 1.0, 'rgba(20, 17, 16, 0.88)', 1202);
    gr2Ctx.strokeStyle = 'rgba(108, 14, 14, 0.84)';
    gr2Ctx.lineWidth = 3.2;
    for (let i = 0; i < 4; i++) {
      gr2Ctx.beginPath();
      gr2Ctx.moveTo(ox + 42 + i * 24, oy + 132);
      gr2Ctx.lineTo(ox + 88 + i * 26 + (rng() - 0.5) * 8, oy + 226);
      gr2Ctx.stroke();
    }
  }
  // (2,0): BEHIND YOU + hollow watching eyes
  {
    const ox = 512, oy = 0;
    scratchText(gr2Ctx, 'BEHIND', ox + 128, oy + 62, 1.08, 'rgba(108, 14, 14, 0.88)', 1301);
    scratchText(gr2Ctx, 'YOU!', ox + 128, oy + 106, 1.12, 'rgba(108, 14, 14, 0.88)', 1302);
    drawJitterCircle(gr2Ctx, ox + 92, oy + 178, 22, 'rgba(18, 16, 16, 0.86)', 3.5, 1303);
    drawJitterCircle(gr2Ctx, ox + 164, oy + 178, 22, 'rgba(18, 16, 16, 0.86)', 3.5, 1304);
    drawJitterCircle(gr2Ctx, ox + 92, oy + 178, 6, 'rgba(130, 14, 14, 0.9)', 4.5, 1305);
    drawJitterCircle(gr2Ctx, ox + 164, oy + 178, 6, 'rgba(130, 14, 14, 0.9)', 4.5, 1306);
  }
  // (3,0): IT WATCHES + tally clusters
  {
    const ox = 768, oy = 0;
    scratchText(gr2Ctx, 'IT', ox + 128, oy + 58, 1.05, 'rgba(22, 18, 16, 0.86)', 1401);
    scratchText(gr2Ctx, 'WATCHES', ox + 128, oy + 98, 1.0, 'rgba(106, 14, 14, 0.88)', 1402);
    gr2Ctx.strokeStyle = 'rgba(24, 20, 18, 0.82)';
    gr2Ctx.lineWidth = 2.6;
    for (let r = 0; r < 2; r++) {
      for (let g = 0; g < 4; g++) {
        const bx = ox + 36 + g * 48;
        const by = oy + 142 + r * 48;
        for (let m = 0; m < 4; m++) {
          gr2Ctx.beginPath();
          gr2Ctx.moveTo(bx + m * 7, by);
          gr2Ctx.lineTo(bx + m * 7 + 1.5, by + 32);
          gr2Ctx.stroke();
        }
        gr2Ctx.beginPath();
        gr2Ctx.moveTo(bx - 4, by + 24);
        gr2Ctx.lineTo(bx + 28, by + 6);
        gr2Ctx.stroke();
      }
    }
  }
  // (0,1): HELP US + dragged nail scratches
  {
    const ox = 0, oy = 256;
    scratchText(gr2Ctx, 'HELP US!', ox + 128, oy + 82, 1.1, 'rgba(116, 16, 16, 0.9)', 1501);
    gr2Ctx.strokeStyle = 'rgba(210, 202, 186, 0.56)';
    gr2Ctx.lineWidth = 2.4;
    for (let c = 0; c < 5; c++) {
      const sx = ox + 58 + c * 32;
      gr2Ctx.beginPath();
      gr2Ctx.moveTo(sx, oy + 132);
      gr2Ctx.lineTo(sx - 6, oy + 232);
      gr2Ctx.stroke();
    }
  }
  // (1,1): DONT BREATHE
  {
    const ox = 256, oy = 256;
    scratchText(gr2Ctx, 'DONT', ox + 128, oy + 82, 1.08, 'rgba(24, 20, 18, 0.88)', 1601);
    scratchText(gr2Ctx, 'BREATHE', ox + 128, oy + 130, 1.02, 'rgba(104, 16, 16, 0.90)', 1602);
    scratchText(gr2Ctx, 'RUN!', ox + 128, oy + 196, 1.12, 'rgba(24, 20, 18, 0.82)', 1603);
  }
  // (2,1): FLOOR 2 WATCHES + spiral glyph
  {
    const ox = 512, oy = 256;
    scratchText(gr2Ctx, 'FLOOR 2', ox + 128, oy + 64, 1.05, 'rgba(110, 16, 16, 0.88)', 1701);
    scratchText(gr2Ctx, 'NOT ALONE', ox + 128, oy + 108, 0.94, 'rgba(20, 18, 18, 0.88)', 1702);
    drawJitterCircle(gr2Ctx, ox + 128, oy + 186, 46, 'rgba(22, 18, 18, 0.84)', 3, 1703);
    drawJitterCircle(gr2Ctx, ox + 128, oy + 186, 26, 'rgba(106, 16, 16, 0.82)', 2.4, 1704);
    drawJitterCircle(gr2Ctx, ox + 128, oy + 186, 9, 'rgba(22, 18, 18, 0.9)', 2.8, 1705);
  }
  // (3,1): Double bloody handprints + "WHY?"
  {
    const ox = 768, oy = 256;
    drawHandprint(gr2Ctx, ox + 82, oy + 106, 0.88, 1801);
    drawHandprint(gr2Ctx, ox + 174, oy + 128, 0.84, 1802);
    scratchText(gr2Ctx, 'WHY?', ox + 128, oy + 216, 1.1, 'rgba(26, 22, 20, 0.86)', 1803);
  }

  {
    const wearRng2 = makeRng(9482);
    gr2Ctx.save();
    gr2Ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 620; i++) {
      const wx = wearRng2() * 1024;
      const wy = wearRng2() * 512;
      const rad = 0.8 + wearRng2() * 2.2;
      gr2Ctx.fillStyle = `rgba(0,0,0,${(0.22 + wearRng2() * 0.42).toFixed(2)})`;
      gr2Ctx.beginPath();
      gr2Ctx.arc(wx, wy, rad, 0, Math.PI * 2);
      gr2Ctx.fill();
    }
    gr2Ctx.restore();
  }
  const horrorGraffitiAtlas2 = track(finalizeColorTex(gr2C, 1, 1, maxAnisotropy));
  horrorGraffitiAtlas2.wrapS = THREE.ClampToEdgeWrapping;
  horrorGraffitiAtlas2.wrapT = THREE.ClampToEdgeWrapping;

  // ---------------------------------------------------------------------------
  // 6f. SOFT BAKED AO SHADOW, LIGHT POOL & MIST TEXTURES
  // ---------------------------------------------------------------------------
  const [aoC, aoCtx] = createCanvas(128, 128);
  const aoGrad = aoCtx.createLinearGradient(0, 0, 0, 128);
  aoGrad.addColorStop(0.0, 'rgba(4, 6, 10, 0.72)');
  aoGrad.addColorStop(0.35, 'rgba(4, 6, 10, 0.28)');
  aoGrad.addColorStop(1.0, 'rgba(4, 6, 10, 0.0)');
  aoCtx.fillStyle = aoGrad;
  aoCtx.fillRect(0, 0, 128, 128);
  const aoShadowTex = track(finalizeColorTex(aoC, 1, 1, 1));
  aoShadowTex.wrapS = THREE.ClampToEdgeWrapping;
  aoShadowTex.wrapT = THREE.ClampToEdgeWrapping;

  const [lpC, lpCtx] = createCanvas(128, 128);
  const lpGrad = lpCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  lpGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.36)');
  lpGrad.addColorStop(0.45, 'rgba(220, 232, 255, 0.14)');
  lpGrad.addColorStop(1.0, 'rgba(200, 220, 255, 0.0)');
  lpCtx.fillStyle = lpGrad;
  lpCtx.fillRect(0, 0, 128, 128);
  const lightPoolTex = track(finalizeColorTex(lpC, 1, 1, 1));
  lightPoolTex.wrapS = THREE.ClampToEdgeWrapping;
  lightPoolTex.wrapT = THREE.ClampToEdgeWrapping;

  const [msC, msCtx] = createCanvas(128, 128);
  const msGrad = msCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  msGrad.addColorStop(0.0, 'rgba(135, 165, 210, 0.34)');
  msGrad.addColorStop(0.55, 'rgba(110, 140, 185, 0.14)');
  msGrad.addColorStop(1.0, 'rgba(90, 120, 165, 0.0)');
  msCtx.fillStyle = msGrad;
  msCtx.fillRect(0, 0, 128, 128);
  const mistTex = track(finalizeColorTex(msC, 1, 1, 1));
  mistTex.wrapS = THREE.ClampToEdgeWrapping;
  mistTex.wrapT = THREE.ClampToEdgeWrapping;

  // ---------------------------------------------------------------------------
  // 6g. EXPOSED CRUMBLING BRICKWORK, RUSTED METAL, WATER PUDDLE, TATTERED CURTAIN & SPARK
  // ---------------------------------------------------------------------------
  const brSize = highDetail ? 256 : 128;
  const brH = new Float32Array(brSize * brSize);
  const brColor = new Uint8Array(brSize * brSize * 4);
  const brRough = new Uint8Array(brSize * brSize * 4);
  const brCols = 4;
  const brRows = 8;
  for (let py = 0; py < brSize; py++) {
    const v = py / brSize;
    for (let px = 0; px < brSize; px++) {
      const u = px / brSize;
      const row = Math.floor(v * brRows);
      const fy = (v * brRows) % 1;
      const uShifted = u * brCols + ((row & 1) === 1 ? 0.5 : 0);
      const col = Math.floor(uShifted);
      const fx = uShifted % 1;
      const mortar = 1 - smoothstep(0.035, 0.095, Math.min(fx, 1 - fx, fy * 1.4, (1 - fy) * 1.4));
      const bHash = hash2(col, row, brCols * 2);
      const grit = periodicFbm(u, v, 14, 3);
      const soot = smoothstep(0.55, 0.85, periodicFbm(u + 0.3, v + 0.6, 4, 2));

      const brickR = (92 + bHash * 36 + (grit - 0.5) * 24) * (1 - soot * 0.42);
      const brickG = (48 + bHash * 20 + (grit - 0.5) * 16) * (1 - soot * 0.42);
      const brickB = (40 + bHash * 14 + (grit - 0.5) * 14) * (1 - soot * 0.40);
      const morShade = 54 + (grit - 0.5) * 18 - soot * 18;

      const idx = (py * brSize + px) * 4;
      brColor[idx] = Math.max(14, Math.min(200, Math.round(brickR * (1 - mortar) + morShade * mortar)));
      brColor[idx + 1] = Math.max(14, Math.min(190, Math.round(brickG * (1 - mortar) + morShade * mortar)));
      brColor[idx + 2] = Math.max(14, Math.min(185, Math.round(brickB * (1 - mortar) + (morShade + 2) * mortar)));
      brColor[idx + 3] = 255;

      brH[py * brSize + px] = clamp01(0.76 - mortar * 0.58 + (grit - 0.5) * 0.22);
      const rb = Math.round(clamp01(0.84 + mortar * 0.14 - soot * 0.08) * 255);
      brRough[idx] = rb;
      brRough[idx + 1] = rb;
      brRough[idx + 2] = rb;
      brRough[idx + 3] = 255;
    }
  }
  const brickColor = track(makeRawDataTex(brColor, brSize, brSize, 2, 2, maxAnisotropy, true));
  const brickNormal = track(makeRawDataTex(buildNormalFromHeight(brH, brSize, 3.4), brSize, brSize, 2, 2, maxAnisotropy, false));
  const brickRough = track(makeRawDataTex(brRough, brSize, brSize, 2, 2, maxAnisotropy, false));

  // Rusted Oxidized Metal (pipes, vents, damaged cabinets & door wear)
  const rmSize = 128;
  const rmColor = new Uint8Array(rmSize * rmSize * 4);
  const rmRough = new Uint8Array(rmSize * rmSize * 4);
  for (let py = 0; py < rmSize; py++) {
    const v = py / rmSize;
    for (let px = 0; px < rmSize; px++) {
      const u = px / rmSize;
      const rustMask = smoothstep(0.42, 0.72, periodicFbm(u, v, 6, 3));
      const pit = periodicNoise(u, v, 32);
      const r = Math.round(38 * (1 - rustMask) + (98 + pit * 36) * rustMask);
      const g = Math.round(44 * (1 - rustMask) + (46 + pit * 18) * rustMask);
      const b = Math.round(50 * (1 - rustMask) + (28 + pit * 10) * rustMask);
      const rb = Math.round(clamp01(0.44 + rustMask * 0.48 + (1 - pit) * 0.08) * 255);
      const idx = (py * rmSize + px) * 4;
      rmColor[idx] = r;
      rmColor[idx + 1] = g;
      rmColor[idx + 2] = b;
      rmColor[idx + 3] = 255;
      rmRough[idx] = rb;
      rmRough[idx + 1] = rb;
      rmRough[idx + 2] = rb;
      rmRough[idx + 3] = 255;
    }
  }
  const rustMetalColor = track(makeRawDataTex(rmColor, rmSize, rmSize, 1, 1, maxAnisotropy, true));
  const rustMetalRough = track(makeRawDataTex(rmRough, rmSize, rmSize, 1, 1, maxAnisotropy, false));

  // Subtle concentric water puddle ripple normal map
  const pdSize = 128;
  const pdH = new Float32Array(pdSize * pdSize);
  for (let py = 0; py < pdSize; py++) {
    const v = py / pdSize - 0.5;
    for (let px = 0; px < pdSize; px++) {
      const u = px / pdSize - 0.5;
      const rad = Math.hypot(u, v);
      const ripple = Math.sin(rad * 42.0) * Math.exp(-rad * 5.2) * 0.25;
      pdH[py * pdSize + px] = clamp01(0.5 + ripple + (periodicNoise(u + 0.5, v + 0.5, 16) - 0.5) * 0.05);
    }
  }
  const puddleNormal = track(makeRawDataTex(buildNormalFromHeight(pdH, pdSize, 1.4), pdSize, pdSize, 1, 1, maxAnisotropy, false));

  // Tattered Faded Window Curtain Fabric (alpha cutout frayed bottom + vertical fold creases)
  const [cuC, cuCtx] = createCanvas(128, 256);
  cuCtx.clearRect(0, 0, 128, 256);
  const cuRng = makeRng(4419);
  for (let x = 0; x < 128; x++) {
    const fold = Math.sin(x * 0.26) * 0.5 + 0.5;
    const tearHeight = 205 + Math.sin(x * 0.19) * 20 + Math.cos(x * 0.51) * 14 + (cuRng() - 0.5) * 12;
    const g = cuCtx.createLinearGradient(0, 0, 0, tearHeight);
    const shade = Math.round(74 + fold * 32);
    g.addColorStop(0.0, `rgba(${shade + 4}, ${shade + 2}, ${shade - 4}, 0.94)`);
    g.addColorStop(0.68, `rgba(${shade - 10}, ${shade - 12}, ${shade - 18}, 0.90)`);
    g.addColorStop(1.0, `rgba(${Math.max(20, shade - 36)}, ${Math.max(20, shade - 38)}, ${Math.max(18, shade - 42)}, 0.85)`);
    cuCtx.fillStyle = g;
    cuCtx.fillRect(x, 0, 1, Math.min(256, tearHeight));
  }
  // Moth-eaten holes near lower third
  cuCtx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 18; i++) {
    cuCtx.beginPath();
    cuCtx.arc(10 + cuRng() * 108, 120 + cuRng() * 90, 2 + cuRng() * 6, 0, Math.PI * 2);
    cuCtx.fill();
  }
  cuCtx.globalCompositeOperation = 'source-over';
  const curtainColor = track(finalizeColorTex(cuC, 1, 1, maxAnisotropy));
  curtainColor.wrapS = THREE.ClampToEdgeWrapping;
  curtainColor.wrapT = THREE.ClampToEdgeWrapping;

  // Bright Electrical Spark Sprite
  const [spC, spCtx] = createCanvas(64, 64);
  const spGrad = spCtx.createRadialGradient(32, 32, 1, 32, 32, 30);
  spGrad.addColorStop(0.0, 'rgba(255, 250, 230, 1.0)');
  spGrad.addColorStop(0.28, 'rgba(255, 210, 120, 0.85)');
  spGrad.addColorStop(0.62, 'rgba(130, 195, 255, 0.35)');
  spGrad.addColorStop(1.0, 'rgba(80, 140, 255, 0.0)');
  spCtx.fillStyle = spGrad;
  spCtx.fillRect(0, 0, 64, 64);
  const sparkTex = track(finalizeColorTex(spC, 1, 1, 1));

  // ---------------------------------------------------------------------------
  // 7. OBSIDIAN BLACK ARMORED SCALES WITH BRANCHING CRIMSON FISSURE VEINS
  // ---------------------------------------------------------------------------
  const sSize = highDetail ? 512 : 256;
  const sHeight = new Float32Array(sSize * sSize);
  const sColorData = new Uint8Array(sSize * sSize * 4);
  const sRoughData = new Uint8Array(sSize * sSize * 4);
  const sEmissiveData = new Uint8Array(sSize * sSize * 4);

  const cols = 14;
  const rows = 16;
  for (let py = 0; py < sSize; py++) {
    const v = py / sSize;
    for (let px = 0; px < sSize; px++) {
      const u = px / sSize;

      const warpX = (periodicFbm(u, v, 8, 2) - 0.5) * 0.016;
      const warpY = (periodicFbm(u + 0.37, v + 0.61, 8, 2) - 0.5) * 0.016;

      const gx = (u + warpX) * cols;
      const gy = (v + warpY) * rows;

      let bestH = 0;
      let cellHash = 0;
      let edgeDist = 1;
      let keelRidge = 0;

      const baseRow = Math.floor(gy);
      const baseCol = Math.floor(gx);
      for (let dr = -1; dr <= 1; dr++) {
        const rr = baseRow + dr;
        const rowShift = (rr & 1) === 0 ? 0.5 : 0.0;
        for (let dc = -1; dc <= 1; dc++) {
          const cc = baseCol + dc;
          const cx = cc + rowShift;
          const cy = rr + 0.5;
          const dx = gx - cx;
          const dy = gy - cy;

          const ax = Math.abs(dx) * 1.18;
          const ay = dy > 0 ? dy * 0.82 : -dy * 1.18;
          const dDiamond = ax * 0.84 + ay * 0.72 + Math.hypot(ax, ay) * 0.30;

          if (dDiamond < 0.72) {
            const hLocal = smoothstep(0.72, 0.14, dDiamond);
            const overlapTilt = clamp01(0.54 + dy * 0.44);
            const centralKeel = Math.exp(-dx * dx * 28) * smoothstep(0.65, 0.08, Math.abs(dy)) * 0.26;
            const totalH = hLocal * (0.66 + 0.34 * overlapTilt) + centralKeel;
            if (totalH > bestH) {
              bestH = totalH;
              cellHash = hash2(cc, rr, cols * 2);
              edgeDist = smoothstep(0.05, 0.30, 0.72 - dDiamond);
              keelRidge = centralKeel;
            }
          }
        }
      }

      const microGrain = periodicFbm(u, v, 32, 3);
      const finePits = periodicNoise(u + 0.19, v + 0.43, 64);
      const scratchNoise = Math.abs(periodicNoise(u * 2.2 + v * 0.7, v * 1.1 - u * 0.5, 24) - 0.5);
      const scratch =
        scratchNoise < 0.014 && microGrain > 0.55 ? (0.014 - scratchNoise) * 38 * bestH : 0;

      const crackWarpU = u + (periodicFbm(u + 0.11, v + 0.23, 6, 3) - 0.5) * 0.14;
      const crackWarpV = v + (periodicFbm(u + 0.57, v + 0.83, 6, 3) - 0.5) * 0.14;
      const ridgeA = Math.abs(periodicFbm(crackWarpU, crackWarpV, 4, 3) - 0.5);
      const ridgeB = Math.abs(periodicFbm(crackWarpU + 0.41, crackWarpV + 0.19, 8, 2) - 0.5);
      const veinMaskRaw = clamp01(
        Math.max(
          smoothstep(0.020, 0.002, ridgeA),
          smoothstep(0.016, 0.002, ridgeB) * 0.78
        )
      );
      const vPoleFade = smoothstep(0.03, 0.14, v) * smoothstep(0.97, 0.86, v);
      const regionCluster = smoothstep(0.38, 0.72, periodicFbm(u * 1.2, v * 1.2, 4, 2));
      const inCrevice = 1 - smoothstep(0.12, 0.58, bestH) * 0.55;
      const fissureMask = veinMaskRaw * vPoleFade * regionCluster * inCrevice;

      const finalH = clamp01(
        bestH * 0.84 + microGrain * 0.12 + (finePits - 0.5) * 0.06 - scratch * 0.22 - fissureMask * 0.14
      );
      sHeight[py * sSize + px] = finalH;

      const plateShade = 0.24 + bestH * 0.62 + microGrain * 0.18;
      const crestHighlight = smoothstep(0.30, 0.84, keelRidge * 4.4 + edgeDist * 0.34);
      const wearEdge = smoothstep(0.42, 0.86, keelRidge * 3.6 + scratch);

      let r =
        (9 + plateShade * 18 + crestHighlight * 15 + wearEdge * 15 + fissureMask * 62) *
        (0.88 + cellHash * 0.24);
      let g =
        (9 + plateShade * 17 + crestHighlight * 14 + wearEdge * 14 + fissureMask * 5) *
        (0.88 + cellHash * 0.22);
      let b =
        (12 + plateShade * 21 + crestHighlight * 18 + wearEdge * 17 + fissureMask * 8) *
        (0.88 + cellHash * 0.22);

      const ao = 0.26 + 0.74 * smoothstep(0.04, 0.46, bestH);
      r = Math.min(255, Math.max(4, Math.round(r * ao)));
      g = Math.min(255, Math.max(4, Math.round(g * ao)));
      b = Math.min(255, Math.max(5, Math.round(b * ao)));

      const roughVal = clamp01(
        0.92 - bestH * 0.36 - keelRidge * 0.32 + (1 - microGrain) * 0.12 + scratch * 0.16
      );
      const rByte = Math.round(roughVal * 255);

      const idx = (py * sSize + px) * 4;
      sColorData[idx] = r;
      sColorData[idx + 1] = g;
      sColorData[idx + 2] = b;
      sColorData[idx + 3] = 255;

      sRoughData[idx] = rByte;
      sRoughData[idx + 1] = rByte;
      sRoughData[idx + 2] = rByte;
      sRoughData[idx + 3] = 255;

      sEmissiveData[idx] = Math.min(255, Math.round(fissureMask * 245));
      sEmissiveData[idx + 1] = Math.min(255, Math.round(fissureMask * 16));
      sEmissiveData[idx + 2] = Math.min(255, Math.round(fissureMask * 18));
      sEmissiveData[idx + 3] = 255;
    }
  }

  const sNormalData = buildNormalFromHeight(sHeight, sSize, 3.6);
  const snakeScaleColor = track(makeRawDataTex(sColorData, sSize, sSize, 3, 2, maxAnisotropy, true));
  const snakeScaleNormal = track(makeRawDataTex(sNormalData, sSize, sSize, 3, 2, maxAnisotropy, false));
  const snakeScaleRoughness = track(makeRawDataTex(sRoughData, sSize, sSize, 3, 2, maxAnisotropy, false));
  const snakeScaleEmissive = track(makeRawDataTex(sEmissiveData, sSize, sSize, 3, 2, maxAnisotropy, true));

  // ---------------------------------------------------------------------------
  // 8. OVERLAPPING OBSIDIAN TRANSVERSE VENTRAL ARMOR PLATES + FINE CRIMSON SEAMS
  // ---------------------------------------------------------------------------
  const bSize = highDetail ? 512 : 256;
  const bHeight = new Float32Array(bSize * bSize);
  const bColorData = new Uint8Array(bSize * bSize * 4);
  const bRoughData = new Uint8Array(bSize * bSize * 4);
  const bEmissiveData = new Uint8Array(bSize * bSize * 4);

  const bellyPlates = 5;
  for (let py = 0; py < bSize; py++) {
    const v = py / bSize;
    for (let px = 0; px < bSize; px++) {
      const u = px / bSize;

      const archCurve = (v + Math.pow(Math.abs(u - 0.5) * 1.45, 1.8) * 0.18) * bellyPlates;
      const plateIdx = Math.floor(archCurve);
      const frac = archCurve - plateIdx;

      const seamMask = smoothstep(0.03, 0.16, frac) * smoothstep(0.99, 0.87, frac);
      const lipBevel = smoothstep(0.08, 0.24, frac) * (1 - smoothstep(0.76, 0.96, frac) * 0.25);
      const upperHighlight = smoothstep(0.10, 0.26, frac) * (1 - smoothstep(0.28, 0.52, frac));
      const plateGrain = periodicFbm(u, v, 24, 3);
      const stressLines = periodicNoise(u * 4, v * 0.8, 32);
      const scratchN = Math.abs(periodicNoise(u * 2.5 + v, v * 1.4 - u, 16) - 0.5);
      const scratch = scratchN < 0.012 ? (0.012 - scratchN) * 44 * seamMask : 0;

      const flankWeight = Math.pow(Math.min(1, Math.abs(u - 0.5) * 2.0), 1.65);
      const veinRidge = Math.abs(periodicFbm(u * 1.4, v * 1.4, 6, 3) - 0.5);
      const seamVein =
        (smoothstep(0.022, 0.002, veinRidge) * (0.35 + flankWeight * 0.65) +
          (1 - smoothstep(0.0, 0.11, frac)) * flankWeight * 0.55) *
        smoothstep(0.42, 0.72, periodicFbm(u * 2, v * 2, 4, 2));

      const plateHash = hash2(plateIdx, 3, 32);
      const h = clamp01(
        seamMask * (0.50 + 0.38 * lipBevel) +
          plateGrain * 0.10 -
          scratch * 0.22 +
          (stressLines - 0.5) * 0.05
      );
      bHeight[py * bSize + px] = h;

      const ao = 0.22 + 0.78 * seamMask;
      const baseLum = (0.32 + h * 0.48 + plateHash * 0.14 + scratch * 0.45) * ao;
      const edgeCatch = upperHighlight * seamMask * 11;

      const r = Math.min(255, Math.round((8 + baseLum * 20 + edgeCatch + seamVein * 34) * ao));
      const g = Math.min(255, Math.round((8 + baseLum * 19 + edgeCatch * 0.95 + seamVein * 3) * ao));
      const b = Math.min(255, Math.round((10 + baseLum * 23 + edgeCatch * 1.05 + seamVein * 4) * ao));

      const rough = clamp01(0.92 - seamMask * 0.40 + (1 - plateGrain) * 0.12 + scratch * 0.18);
      const rByte = Math.round(rough * 255);

      const idx = (py * bSize + px) * 4;
      bColorData[idx] = r;
      bColorData[idx + 1] = g;
      bColorData[idx + 2] = b;
      bColorData[idx + 3] = 255;

      bRoughData[idx] = rByte;
      bRoughData[idx + 1] = rByte;
      bRoughData[idx + 2] = rByte;
      bRoughData[idx + 3] = 255;

      bEmissiveData[idx] = Math.min(255, Math.round(seamVein * 225));
      bEmissiveData[idx + 1] = Math.min(255, Math.round(seamVein * 14));
      bEmissiveData[idx + 2] = Math.min(255, Math.round(seamVein * 16));
      bEmissiveData[idx + 3] = 255;
    }
  }

  const bNormalData = buildNormalFromHeight(bHeight, bSize, 3.1);
  const snakeBellyColor = track(makeRawDataTex(bColorData, bSize, bSize, 1, 1, maxAnisotropy, true));
  const snakeBellyNormal = track(makeRawDataTex(bNormalData, bSize, bSize, 1, 1, maxAnisotropy, false));
  const snakeBellyRoughness = track(makeRawDataTex(bRoughData, bSize, bSize, 1, 1, maxAnisotropy, false));
  const snakeBellyEmissive = track(makeRawDataTex(bEmissiveData, bSize, bSize, 1, 1, maxAnisotropy, true));

  // ---------------------------------------------------------------------------
  // 9. STRIATED JET-BLACK OBSIDIAN KERATIN HORNS & SCYTHE SPINES
  // ---------------------------------------------------------------------------
  const hSize = highDetail ? 256 : 128;
  const hHeight = new Float32Array(hSize * hSize);
  const hColorData = new Uint8Array(hSize * hSize * 4);
  const hRoughData = new Uint8Array(hSize * hSize * 4);

  for (let py = 0; py < hSize; py++) {
    const v = py / hSize;
    for (let px = 0; px < hSize; px++) {
      const u = px / hSize;
      const longitudinalGroove = periodicNoise(u, v * 0.22, 24);
      const growthRings = Math.sin(v * Math.PI * 16 + periodicNoise(u, v, 8) * 2.5) * 0.5 + 0.5;
      const micro = periodicFbm(u, v, 20, 2);

      const h = clamp01(longitudinalGroove * 0.55 + growthRings * 0.25 + micro * 0.2);
      hHeight[py * hSize + px] = h;

      const tipEdge = smoothstep(0.38, 0.96, v);
      const r = Math.min(255, Math.round(10 + h * 20 + tipEdge * 18));
      const g = Math.min(255, Math.round(10 + h * 18 + tipEdge * 15));
      const b = Math.min(255, Math.round(13 + h * 22 + tipEdge * 19));

      const rough = clamp01(0.76 - h * 0.24 - tipEdge * 0.16);
      const rByte = Math.round(rough * 255);

      const idx = (py * hSize + px) * 4;
      hColorData[idx] = r;
      hColorData[idx + 1] = g;
      hColorData[idx + 2] = b;
      hColorData[idx + 3] = 255;

      hRoughData[idx] = rByte;
      hRoughData[idx + 1] = rByte;
      hRoughData[idx + 2] = rByte;
      hRoughData[idx + 3] = 255;
    }
  }
  const hNormalData = buildNormalFromHeight(hHeight, hSize, 2.4);
  const snakeHornColor = track(makeRawDataTex(hColorData, hSize, hSize, 1, 1, maxAnisotropy, true));
  const snakeHornNormal = track(makeRawDataTex(hNormalData, hSize, hSize, 1, 1, maxAnisotropy, false));
  const snakeHornRoughness = track(makeRawDataTex(hRoughData, hSize, hSize, 1, 1, maxAnisotropy, false));

  // ---------------------------------------------------------------------------
  // 10. NEEDLE FANGS STAINED CRIMSON FROM MAW GLOW
  // ---------------------------------------------------------------------------
  const [fC, fCtx] = createCanvas(128, 128);
  const fGrad = fCtx.createLinearGradient(0, 0, 0, 128);
  fGrad.addColorStop(0.0, '#1e0204');
  fGrad.addColorStop(0.25, '#681c1a');
  fGrad.addColorStop(0.72, '#9c786e');
  fGrad.addColorStop(1.0, '#d2aba0');
  fCtx.fillStyle = fGrad;
  fCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 40; i++) {
    fCtx.fillStyle = i % 2 === 0 ? 'rgba(30,4,6,0.22)' : 'rgba(255,205,196,0.12)';
    fCtx.fillRect((i * 19) % 128, 18 + (i % 7) * 8, 2, 72);
  }
  const snakeFangColor = track(finalizeColorTex(fC, 1, 1, maxAnisotropy));

  const [frC, frCtx] = createCanvas(128, 128);
  const frGrad = frCtx.createLinearGradient(0, 0, 0, 128);
  frGrad.addColorStop(0.0, '#848484');
  frGrad.addColorStop(0.45, '#545454');
  frGrad.addColorStop(1.0, '#2a2a2a');
  frCtx.fillStyle = frGrad;
  frCtx.fillRect(0, 0, 128, 128);
  const snakeFangRoughness = track(finalizeDataTex(frC, 1, 1, maxAnisotropy));

  // ---------------------------------------------------------------------------
  // 11. INCANDESCENT BLOOD-CRIMSON EYE WITH RAZOR VERTICAL SLIT PUPIL
  // ---------------------------------------------------------------------------
  const [eC, eCtx] = createCanvas(128, 128);
  eCtx.fillStyle = '#090002';
  eCtx.fillRect(0, 0, 128, 128);
  const eGrad = eCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  eGrad.addColorStop(0.0, '#ff9878');
  eGrad.addColorStop(0.26, '#ff2624');
  eGrad.addColorStop(0.62, '#c80614');
  eGrad.addColorStop(0.88, '#4a0006');
  eGrad.addColorStop(1.0, '#0a0002');
  eCtx.fillStyle = eGrad;
  eCtx.fillRect(0, 0, 128, 128);
  eCtx.strokeStyle = 'rgba(255, 118, 96, 0.42)';
  eCtx.lineWidth = 1.6;
  for (let a = 0; a < 28; a++) {
    const ang = (a / 28) * Math.PI * 2;
    eCtx.beginPath();
    eCtx.moveTo(64 + Math.cos(ang) * 14, 64 + Math.sin(ang) * 14);
    eCtx.lineTo(64 + Math.cos(ang) * 56, 64 + Math.sin(ang) * 56);
    eCtx.stroke();
  }
  eCtx.fillStyle = '#040001';
  eCtx.beginPath();
  eCtx.ellipse(64, 64, 7.5, 44, 0, 0, Math.PI * 2);
  eCtx.fill();
  const snakeEyeColor = track(finalizeColorTex(eC, 1, 1, maxAnisotropy));

  // ---------------------------------------------------------------------------
  // 12. BLAZING CRIMSON INFERNAL MAW & RIBBED GULLET
  // ---------------------------------------------------------------------------
  const [mC, mCtx] = createCanvas(256, 256);
  const mGrad = mCtx.createRadialGradient(128, 136, 10, 128, 132, 128);
  mGrad.addColorStop(0.0, '#d82834');
  mGrad.addColorStop(0.36, '#96121d');
  mGrad.addColorStop(0.72, '#48040a');
  mGrad.addColorStop(1.0, '#140103');
  mCtx.fillStyle = mGrad;
  mCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 15; r++) {
    const ry = 14 + r * 16;
    mCtx.strokeStyle = r % 2 === 0 ? 'rgba(18, 0, 3, 0.56)' : 'rgba(230, 64, 72, 0.32)';
    mCtx.lineWidth = 4.2;
    mCtx.beginPath();
    mCtx.moveTo(12, ry);
    mCtx.quadraticCurveTo(128, ry + 18, 244, ry);
    mCtx.stroke();
  }
  const snakeMouthColor = track(finalizeColorTex(mC, 1, 1, maxAnisotropy));

  // 13. Weathered Locker Steel Enamel (Scuffs, Rust Spots & Grime)
  const [lC, lCtx] = createCanvas(256, 512);
  lCtx.fillStyle = '#3f5160';
  lCtx.fillRect(0, 0, 256, 512);
  lCtx.strokeStyle = '#212c36';
  lCtx.lineWidth = 8;
  lCtx.strokeRect(8, 8, 240, 496);
  lCtx.fillStyle = '#161e25';
  for (let i = 0; i < 6; i++) {
    lCtx.fillRect(48, 46 + i * 16, 160, 7);
    lCtx.fillRect(48, 360 + i * 16, 160, 7);
  }
  const lckRng = makeRng(992);
  for (let i = 0; i < 28; i++) {
    lCtx.fillStyle = i % 3 === 0 ? 'rgba(84, 52, 34, 0.24)' : 'rgba(22, 26, 30, 0.22)';
    lCtx.fillRect(lckRng() * 220 + 16, lckRng() * 480 + 16, 6 + lckRng() * 24, 3 + lckRng() * 14);
  }
  lCtx.fillStyle = '#9ea8b0';
  lCtx.fillRect(204, 232, 16, 48);
  const lockerColor = track(finalizeColorTex(lC, 1, 1, maxAnisotropy));

  const [lrC, lrCtx] = createCanvas(128, 256);
  lrCtx.fillStyle = '#7c7c7c';
  lrCtx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 40; i++) {
    lrCtx.fillStyle = i % 2 === 0 ? '#a8a8a8' : '#585858';
    lrCtx.fillRect((i * 29) % 116, (i * 47) % 240, 12, 12);
  }
  const lockerRough = track(finalizeDataTex(lrC, 1, 1, maxAnisotropy));

  // 14. Brushed Stainless Steel (Elevator Cabin & Door Panels)
  const [bsC, bsCtx] = createCanvas(256, 256);
  bsCtx.fillStyle = '#8b95a0';
  bsCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const streak = ((y * 37) % 24) - 12;
    bsCtx.fillStyle = `rgb(${140 + streak}, ${150 + streak}, ${162 + streak})`;
    bsCtx.fillRect(0, y, 256, 1);
  }
  bsCtx.strokeStyle = 'rgba(20, 26, 34, 0.42)';
  bsCtx.lineWidth = 4;
  bsCtx.strokeRect(2, 2, 252, 252);
  const brushedSteelColor = track(finalizeColorTex(bsC, 1, 1, maxAnisotropy));

  // 15. Soft Volumetric Moonlight/Fluorescent Beam Gradient
  const [vsC, vsCtx] = createCanvas(128, 256);
  const vGrad = vsCtx.createLinearGradient(0, 0, 0, 256);
  vGrad.addColorStop(0.0, 'rgba(155, 198, 250, 0.25)');
  vGrad.addColorStop(0.45, 'rgba(120, 168, 230, 0.11)');
  vGrad.addColorStop(1.0, 'rgba(90, 140, 210, 0.0)');
  vsCtx.fillStyle = vGrad;
  vsCtx.fillRect(0, 0, 128, 256);
  vsCtx.globalCompositeOperation = 'destination-in';
  const hGrad = vsCtx.createLinearGradient(0, 0, 128, 0);
  hGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
  hGrad.addColorStop(0.25, 'rgba(255,255,255,1)');
  hGrad.addColorStop(0.75, 'rgba(255,255,255,1)');
  hGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
  vsCtx.fillStyle = hGrad;
  vsCtx.fillRect(0, 0, 128, 256);
  const volumetricShaftTex = track(finalizeColorTex(vsC, 1, 1, 1));
  volumetricShaftTex.wrapS = THREE.ClampToEdgeWrapping;
  volumetricShaftTex.wrapT = THREE.ClampToEdgeWrapping;

  // 16. Soft Radial Dust Mote Sprite
  const [dmC, dmCtx] = createCanvas(64, 64);
  const dmGrad = dmCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  dmGrad.addColorStop(0, 'rgba(220, 236, 255, 0.92)');
  dmGrad.addColorStop(0.45, 'rgba(180, 210, 250, 0.36)');
  dmGrad.addColorStop(1, 'rgba(150, 185, 235, 0)');
  dmCtx.fillStyle = dmGrad;
  dmCtx.fillRect(0, 0, 64, 64);
  const dustParticleTex = track(finalizeColorTex(dmC, 1, 1, 1));

  // 17. Stained Ruled School Worksheet / Torn Notebook Paper
  const [ppC, ppCtx] = createCanvas(256, 256);
  ppCtx.fillStyle = '#c8bfa6';
  ppCtx.fillRect(0, 0, 256, 256);
  const ppRng = makeRng(4419);
  for (let y = 24; y < 246; y += 12) {
    ppCtx.strokeStyle = 'rgba(72, 108, 152, 0.34)';
    ppCtx.lineWidth = 1;
    ppCtx.beginPath();
    ppCtx.moveTo(10, y);
    ppCtx.lineTo(246, y);
    ppCtx.stroke();
  }
  ppCtx.strokeStyle = 'rgba(155, 68, 72, 0.38)';
  ppCtx.lineWidth = 1.5;
  ppCtx.beginPath();
  ppCtx.moveTo(34, 6);
  ppCtx.lineTo(34, 250);
  ppCtx.stroke();
  // Faint frantic handwriting lines & ink smears
  ppCtx.strokeStyle = 'rgba(34, 32, 30, 0.42)';
  ppCtx.lineWidth = 1.4;
  for (let line = 0; line < 13; line++) {
    const ly = 32 + line * 12;
    const len = 65 + ppRng() * 145;
    ppCtx.beginPath();
    ppCtx.moveTo(42, ly);
    for (let sx = 46; sx < 42 + len; sx += 10) {
      ppCtx.lineTo(sx, ly + (ppRng() - 0.5) * 3.5);
    }
    ppCtx.stroke();
  }
  // Age stains & water smudges
  for (let i = 0; i < 9; i++) {
    const sx = ppRng() * 256;
    const sy = ppRng() * 256;
    const sr = 18 + ppRng() * 44;
    const sg = ppCtx.createRadialGradient(sx, sy, 2, sx, sy, sr);
    sg.addColorStop(0, 'rgba(84, 66, 44, 0.24)');
    sg.addColorStop(1, 'rgba(84, 66, 44, 0)');
    ppCtx.fillStyle = sg;
    ppCtx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  }
  ppCtx.strokeStyle = 'rgba(62, 52, 38, 0.42)';
  ppCtx.lineWidth = 4;
  ppCtx.strokeRect(2, 2, 252, 252);
  const paperSheetTex = track(finalizeColorTex(ppC, 1, 1, maxAnisotropy));

  // 18. Weathered Composition / Spiral Notebook Cover
  const [nbC, nbCtx] = createCanvas(256, 256);
  nbCtx.fillStyle = '#252b34';
  nbCtx.fillRect(0, 0, 256, 256);
  const nbRng = makeRng(7731);
  for (let i = 0; i < 420; i++) {
    nbCtx.fillStyle = i % 3 === 0 ? 'rgba(200, 206, 212, 0.14)' : 'rgba(12, 15, 20, 0.28)';
    nbCtx.fillRect(nbRng() * 256, nbRng() * 256, 2 + nbRng() * 6, 2 + nbRng() * 6);
  }
  // Spine binding tape + worn label
  nbCtx.fillStyle = '#12151a';
  nbCtx.fillRect(0, 0, 26, 256);
  nbCtx.fillStyle = '#b4ab94';
  nbCtx.fillRect(72, 56, 126, 54);
  nbCtx.strokeStyle = 'rgba(40, 35, 30, 0.48)';
  nbCtx.lineWidth = 2;
  nbCtx.strokeRect(74, 58, 122, 50);
  nbCtx.fillStyle = 'rgba(30, 28, 25, 0.55)';
  nbCtx.fillRect(88, 74, 90, 4);
  nbCtx.fillRect(88, 90, 70, 4);
  const notebookCoverTex = track(finalizeColorTex(nbC, 1, 1, maxAnisotropy));

  // 19. Dirty Classroom Floor Grime, Dust & Water-Stain Decal (Alpha feathered)
  const [fgC, fgCtx] = createCanvas(256, 256);
  fgCtx.clearRect(0, 0, 256, 256);
  const fgRng = makeRng(5513);
  for (let i = 0; i < 24; i++) {
    const cx = 48 + fgRng() * 160;
    const cy = 48 + fgRng() * 160;
    const r = 26 + fgRng() * 64;
    const g = fgCtx.createRadialGradient(cx, cy, 2, cx, cy, r);
    const tone = i % 3 === 0 ? '20, 18, 14' : i % 3 === 1 ? '40, 32, 22' : '12, 14, 12';
    g.addColorStop(0, `rgba(${tone}, ${0.32 + fgRng() * 0.28})`);
    g.addColorStop(0.6, `rgba(${tone}, 0.18)`);
    g.addColorStop(1, `rgba(${tone}, 0)`);
    fgCtx.fillStyle = g;
    fgCtx.beginPath();
    fgCtx.arc(cx, cy, r, 0, Math.PI * 2);
    fgCtx.fill();
  }
  // Subtle dark scuff streaks
  for (let i = 0; i < 32; i++) {
    fgCtx.strokeStyle = `rgba(14, 14, 12, ${0.18 + fgRng() * 0.24})`;
    fgCtx.lineWidth = 1.4 + fgRng() * 2.8;
    const sx = 36 + fgRng() * 184;
    const sy = 36 + fgRng() * 184;
    fgCtx.beginPath();
    fgCtx.moveTo(sx, sy);
    fgCtx.lineTo(sx + (fgRng() - 0.5) * 40, sy + (fgRng() - 0.5) * 30);
    fgCtx.stroke();
  }
  const floorGrimeTex = track(finalizeColorTex(fgC, 1, 1, maxAnisotropy));
  floorGrimeTex.wrapS = THREE.ClampToEdgeWrapping;
  floorGrimeTex.wrapT = THREE.ClampToEdgeWrapping;

  // 20. Dusty Abandoned Corner Cobweb Filaments (Alpha feathered radial & sagging strands)
  const [cwC, cwCtx] = createCanvas(256, 256);
  cwCtx.clearRect(0, 0, 256, 256);
  const cwRng = makeRng(8842);
  // Anchor fan from top-left and top-right down toward center-bottom so plane bridges corners cleanly
  const spokes = 11;
  const originX = 128;
  const originY = 12;
  const spokeEnds: Array<[number, number]> = [];
  for (let s = 0; s < spokes; s++) {
    const t = s / (spokes - 1);
    const ang = (t - 0.5) * (Math.PI * 0.86);
    const len = 175 + cwRng() * 68;
    const ex = originX + Math.sin(ang) * len;
    const ey = originY + Math.cos(ang) * len;
    spokeEnds.push([ex, ey]);
    cwCtx.strokeStyle = `rgba(210, 214, 218, ${0.34 + cwRng() * 0.24})`;
    cwCtx.lineWidth = 1.0 + cwRng() * 0.6;
    cwCtx.beginPath();
    cwCtx.moveTo(originX + (t - 0.5) * 44, originY);
    cwCtx.lineTo(ex, ey);
    cwCtx.stroke();
  }
  // Sagging spiral web rings with torn gaps
  for (let ring = 1; ring <= 8; ring++) {
    const rt = ring / 9;
    for (let s = 0; s < spokeEnds.length - 1; s++) {
      if (cwRng() < 0.16) continue; // torn neglected gap
      const t0 = s / (spokes - 1);
      const t1 = (s + 1) / (spokes - 1);
      const sx0 = originX + (t0 - 0.5) * 44;
      const sx1 = originX + (t1 - 0.5) * 44;
      const x0 = sx0 + (spokeEnds[s][0] - sx0) * rt;
      const y0 = originY + (spokeEnds[s][1] - originY) * rt;
      const x1 = sx1 + (spokeEnds[s + 1][0] - sx1) * rt;
      const y1 = originY + (spokeEnds[s + 1][1] - originY) * rt;
      const midX = (x0 + x1) * 0.5;
      const midY = (y0 + y1) * 0.5 + 7 + rt * 10;
      cwCtx.strokeStyle = `rgba(202, 206, 210, ${0.26 + (1 - rt) * 0.24})`;
      cwCtx.lineWidth = 0.9;
      cwCtx.beginPath();
      cwCtx.moveTo(x0, y0);
      cwCtx.quadraticCurveTo(midX, midY, x1, y1);
      cwCtx.stroke();
    }
  }
  const cobwebTex = track(finalizeColorTex(cwC, 1, 1, maxAnisotropy));
  cobwebTex.wrapS = THREE.ClampToEdgeWrapping;
  cobwebTex.wrapT = THREE.ClampToEdgeWrapping;

  return {
    terrazzoColor,
    terrazzoNormal,
    terrazzoRough,
    wallColor,
    wallNormal,
    wallRough,
    gymWoodColor,
    gymWoodNormal,
    gymWoodRough,
    oakColor,
    oakNormal,
    concreteColor,
    concreteNormal,
    concreteRough,
    courtyardStoneColor,
    courtyardStoneNormal,
    ceilingTileColor,
    ceilingTileNormal,
    ivyLeafColor,
    ivyLeafNormal,
    ivyLeafRough,
    vineBarkColor,
    vineBarkNormal,
    mossColor,
    horrorGraffitiAtlas,
    horrorGraffitiAtlas2,
    aoShadowTex,
    lightPoolTex,
    mistTex,
    brickColor,
    brickNormal,
    brickRough,
    rustMetalColor,
    rustMetalRough,
    puddleNormal,
    curtainColor,
    sparkTex,
    snakeScaleColor,
    snakeScaleNormal,
    snakeScaleRoughness,
    snakeScaleEmissive,
    snakeBellyColor,
    snakeBellyNormal,
    snakeBellyRoughness,
    snakeBellyEmissive,
    snakeHornColor,
    snakeHornNormal,
    snakeHornRoughness,
    snakeFangColor,
    snakeFangRoughness,
    snakeEyeColor,
    snakeMouthColor,
    lockerColor,
    lockerRough,
    brushedSteelColor,
    volumetricShaftTex,
    dustParticleTex,
    paperSheetTex,
    notebookCoverTex,
    floorGrimeTex,
    cobwebTex,
    dispose: () => {
      created.forEach((t) => t.dispose());
    },
  };
}
