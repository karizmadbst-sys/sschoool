import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';

export interface MaterialLibrary {
  floorTerrazzo: THREE.MeshStandardMaterial;
  wallPlaster: THREE.MeshStandardMaterial;
  ceilingConcrete: THREE.MeshStandardMaterial;
  ceilingTile: THREE.MeshStandardMaterial;
  gymFloor: THREE.MeshStandardMaterial;
  oakWood: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  brushedBrass: THREE.MeshStandardMaterial;
  lockerSteel: THREE.MeshStandardMaterial;
  doorWood: THREE.MeshStandardMaterial;
  exitDoorSteel: THREE.MeshStandardMaterial;
  courtyardStone: THREE.MeshStandardMaterial;
  grassGround: THREE.MeshStandardMaterial;
  glassPane: THREE.MeshStandardMaterial;
  chalkboard: THREE.MeshStandardMaterial;
  labTile: THREE.MeshStandardMaterial;
  ivyLeaf: THREE.MeshStandardMaterial;
  vineBark: THREE.MeshStandardMaterial;
  mossCluster: THREE.MeshStandardMaterial;
  wallDrawing: THREE.MeshStandardMaterial;
  wallDrawing2: THREE.MeshStandardMaterial;
  garbageBag: THREE.MeshStandardMaterial;
  trashScrap: THREE.MeshStandardMaterial;
  debrisPaper: THREE.MeshStandardMaterial;
  debrisPlaster: THREE.MeshStandardMaterial;
  exposedCable: THREE.MeshStandardMaterial;
  contactAO: THREE.MeshBasicMaterial;
  lightPool: THREE.MeshBasicMaterial;
  mistLayer: THREE.MeshBasicMaterial;
  snakeBody: THREE.MeshStandardMaterial;
  snakeBelly: THREE.MeshStandardMaterial;
  snakeSpike: THREE.MeshStandardMaterial;
  snakeEye: THREE.MeshStandardMaterial;
  snakeFang: THREE.MeshStandardMaterial;
  snakeMouth: THREE.MeshStandardMaterial;
  snakeGums: THREE.MeshPhysicalMaterial;
  snakeThroatDark: THREE.MeshStandardMaterial;
  snakeSaliva: THREE.MeshPhysicalMaterial;
  keycardGlow: THREE.MeshStandardMaterial;
  emissiveFixture: THREE.MeshStandardMaterial;
  warmFixture: THREE.MeshStandardMaterial;
  deadFixture: THREE.MeshStandardMaterial;
  emergencyLight: THREE.MeshStandardMaterial;
  elevatorSteel: THREE.MeshStandardMaterial;
  elevatorFloor: THREE.MeshStandardMaterial;
  volumetricShaft: THREE.MeshBasicMaterial;
  dustParticle: THREE.PointsMaterial;
  exposedBrick: THREE.MeshStandardMaterial;
  rustMetal: THREE.MeshStandardMaterial;
  waterPuddle: THREE.MeshStandardMaterial;
  tatteredCurtain: THREE.MeshStandardMaterial;
  brokenGlass: THREE.MeshStandardMaterial;
  clawDarkInterior: THREE.MeshStandardMaterial;
  sparkParticle: THREE.PointsMaterial;
  bark: THREE.MeshStandardMaterial;
  foliage: THREE.MeshStandardMaterial;
  notebookCover: THREE.MeshStandardMaterial;
  floorGrimeDecal: THREE.MeshStandardMaterial;
  cobweb: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createMaterialLibrary(
  tex: ProceduralTextureSet,
  isSoftwareGl: boolean
): MaterialLibrary {
  const mats: THREE.Material[] = [];
  const reg = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  // Aged school terrazzo with subtle realistic waxed/damp specular reflections
  const floorTerrazzo = reg(
    new THREE.MeshStandardMaterial({
      map: tex.terrazzoColor,
      normalMap: tex.terrazzoNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.terrazzoRough,
      roughness: 0.92,
      metalness: 0.08,
      envMapIntensity: 0.45,
    })
  );

  // Peeling, stained, cracked abandoned plaster walls
  const wallPlaster = reg(
    new THREE.MeshStandardMaterial({
      map: tex.wallColor,
      normalMap: tex.wallNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: tex.wallRough,
      roughness: 0.96,
      metalness: 0.02,
      envMapIntensity: 0.16,
    })
  );

  // Aged cast concrete for ceilings, columns, and stairwell shells
  const ceilingConcrete = reg(
    new THREE.MeshStandardMaterial({
      map: tex.concreteColor,
      normalMap: tex.concreteNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.concreteRough,
      roughness: 0.95,
      metalness: 0.04,
      envMapIntensity: 0.15,
    })
  );

  const ceilingTile = reg(
    new THREE.MeshStandardMaterial({
      map: tex.ceilingTileColor,
      normalMap: tex.ceilingTileNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.14,
    })
  );

  // Weathered scuffed maple court with subtle lacquer reflections
  const gymFloor = reg(
    new THREE.MeshStandardMaterial({
      map: tex.gymWoodColor,
      normalMap: tex.gymWoodNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tex.gymWoodRough,
      roughness: 0.88,
      metalness: 0.06,
      envMapIntensity: 0.48,
    })
  );

  const oakWood = reg(
    new THREE.MeshStandardMaterial({
      map: tex.oakColor,
      normalMap: tex.oakNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.72,
      metalness: 0.04,
      envMapIntensity: 0.22,
    })
  );

  const darkSteel = reg(
    new THREE.MeshStandardMaterial({
      color: 0x2c333c,
      roughness: 0.42,
      metalness: 0.78,
      envMapIntensity: 0.75,
    })
  );

  const brushedBrass = reg(
    new THREE.MeshStandardMaterial({
      color: 0xa6833e,
      roughness: 0.34,
      metalness: 0.82,
      envMapIntensity: 0.8,
    })
  );

  const lockerSteel = reg(
    new THREE.MeshStandardMaterial({
      map: tex.lockerColor,
      roughnessMap: tex.lockerRough,
      color: 0x9aa5b2,
      roughness: 0.75,
      metalness: 0.48,
      envMapIntensity: 0.6,
    })
  );

  const doorWood = reg(
    new THREE.MeshStandardMaterial({
      map: tex.oakColor,
      normalMap: tex.oakNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      color: 0x8e6b4a,
      roughness: 0.64,
      metalness: 0.05,
      envMapIntensity: 0.24,
    })
  );

  const exitDoorSteel = reg(
    new THREE.MeshStandardMaterial({
      color: 0x204b3b,
      roughness: 0.4,
      metalness: 0.72,
      envMapIntensity: 0.55,
    })
  );

  const courtyardStone = reg(
    new THREE.MeshStandardMaterial({
      map: tex.courtyardStoneColor,
      normalMap: tex.courtyardStoneNormal,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.22,
    })
  );

  const grassGround = reg(
    new THREE.MeshStandardMaterial({
      color: 0x243b23,
      roughness: 0.94,
      metalness: 0.0,
    })
  );

  const glassPane = reg(
    new THREE.MeshStandardMaterial({
      color: 0x8db6d4,
      roughness: 0.14,
      metalness: isSoftwareGl ? 0.1 : 0.28,
      transparent: true,
      opacity: 0.26,
      envMapIntensity: 0.75,
      depthWrite: false,
    })
  );

  const chalkboard = reg(
    new THREE.MeshStandardMaterial({
      color: 0x1a3324,
      roughness: 0.9,
      metalness: 0.02,
    })
  );

  const labTile = reg(
    new THREE.MeshStandardMaterial({
      map: tex.terrazzoColor,
      normalMap: tex.terrazzoNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: tex.terrazzoRough,
      color: 0x7e8d98,
      roughness: 0.85,
      metalness: 0.12,
      envMapIntensity: 0.45,
    })
  );

  // Realistic 3D Climbing Ivy Leaves (Alpha cutout + veined normal + waxy cuticle roughness)
  const ivyLeaf = reg(
    new THREE.MeshStandardMaterial({
      map: tex.ivyLeafColor,
      normalMap: tex.ivyLeafNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: tex.ivyLeafRough,
      roughness: 0.88,
      metalness: 0.02,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      envMapIntensity: 0.45,
    })
  );

  const vineBark = reg(
    new THREE.MeshStandardMaterial({
      map: tex.vineBarkColor,
      normalMap: tex.vineBarkNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.25,
    })
  );

  const mossCluster = reg(
    new THREE.MeshStandardMaterial({
      map: tex.mossColor,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.2,
    })
  );

  // Physically painted/scratched wall drawings (no emissive glow; responds realistically to flashlight)
  const wallDrawing = reg(
    new THREE.MeshStandardMaterial({
      map: tex.horrorGraffitiAtlas,
      transparent: true,
      alphaTest: 0.04,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.10,
    })
  );

  const wallDrawing2 = reg(
    new THREE.MeshStandardMaterial({
      map: tex.horrorGraffitiAtlas2,
      transparent: true,
      alphaTest: 0.04,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.10,
    })
  );

  const garbageBag = reg(
    new THREE.MeshStandardMaterial({
      color: 0x16191d,
      normalMap: tex.wallNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.42,
      metalness: 0.06,
      envMapIntensity: 0.36,
    })
  );

  const trashScrap = reg(
    new THREE.MeshStandardMaterial({
      color: 0xb8b2a8,
      roughness: 0.52,
      metalness: 0.35,
      envMapIntensity: 0.32,
    })
  );

  const debrisPaper = reg(
    new THREE.MeshStandardMaterial({
      map: tex.paperSheetTex,
      color: 0xd6cebc,
      roughness: 0.94,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.14,
    })
  );

  const debrisPlaster = reg(
    new THREE.MeshStandardMaterial({
      map: tex.concreteColor,
      color: 0x8f8c84,
      roughness: 0.94,
      metalness: 0.02,
    })
  );

  const exposedCable = reg(
    new THREE.MeshStandardMaterial({
      color: 0x16191e,
      roughness: 0.56,
      metalness: 0.25,
    })
  );

  const contactAO = reg(
    new THREE.MeshBasicMaterial({
      map: tex.aoShadowTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const lightPool = reg(
    new THREE.MeshBasicMaterial({
      map: tex.lightPoolTex,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const mistLayer = reg(
    new THREE.MeshBasicMaterial({
      map: tex.mistTex,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    })
  );

  // Armored Obsidian-Black Scales with Sharp Crimson Fissure Veins
  const snakeBody = reg(
    new THREE.MeshStandardMaterial({
      map: tex.snakeScaleColor,
      normalMap: tex.snakeScaleNormal,
      normalScale: new THREE.Vector2(1.85, 1.85),
      roughnessMap: tex.snakeScaleRoughness,
      roughness: 0.96,
      metalness: 0.16,
      envMapIntensity: 0.86,
      emissiveMap: tex.snakeScaleEmissive,
      emissive: 0xff161c,
      emissiveIntensity: 0.95,
    })
  );

  const snakeBelly = reg(
    new THREE.MeshStandardMaterial({
      map: tex.snakeBellyColor,
      normalMap: tex.snakeBellyNormal,
      normalScale: new THREE.Vector2(1.55, 1.55),
      roughnessMap: tex.snakeBellyRoughness,
      roughness: 1.0,
      metalness: 0.16,
      envMapIntensity: 0.78,
      emissiveMap: tex.snakeBellyEmissive,
      emissive: 0xff161c,
      emissiveIntensity: 0.78,
    })
  );

  const snakeSpike = reg(
    new THREE.MeshStandardMaterial({
      map: tex.snakeHornColor,
      normalMap: tex.snakeHornNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: tex.snakeHornRoughness,
      roughness: 0.95,
      metalness: 0.12,
      envMapIntensity: 0.78,
      emissive: 0x100203,
      emissiveIntensity: 0.08,
    })
  );

  const snakeEye = reg(
    new THREE.MeshStandardMaterial({
      map: tex.snakeEyeColor,
      emissiveMap: tex.snakeEyeColor,
      color: 0x54040a,
      emissive: 0xff262c,
      emissiveIntensity: 2.55,
      roughness: 0.08,
      metalness: 0.04,
      envMapIntensity: 0.65,
    })
  );

  const snakeFang = reg(
    new THREE.MeshStandardMaterial({
      map: tex.snakeFangColor,
      roughnessMap: tex.snakeFangRoughness,
      roughness: 0.9,
      metalness: 0.06,
      envMapIntensity: 0.85,
      emissive: 0x38080b,
      emissiveIntensity: 0.24,
    })
  );

  const snakeMouth = reg(
    new THREE.MeshStandardMaterial({
      map: tex.snakeMouthColor,
      color: 0x821822,
      emissive: 0x2e0408,
      emissiveIntensity: 0.24,
      roughness: 0.18,
      metalness: 0.02,
      envMapIntensity: 0.92,
      side: THREE.DoubleSide,
    })
  );

  const snakeGums = reg(
    new THREE.MeshPhysicalMaterial({
      map: tex.snakeMouthColor,
      color: 0x941e2a,
      emissive: 0x260306,
      emissiveIntensity: 0.20,
      roughness: 0.14,
      metalness: 0.02,
      clearcoat: isSoftwareGl ? 0 : 0.94,
      clearcoatRoughness: 0.07,
      envMapIntensity: 1.0,
      side: THREE.DoubleSide,
    })
  );

  const snakeThroatDark = reg(
    new THREE.MeshStandardMaterial({
      color: 0x050102,
      roughness: 0.52,
      metalness: 0.0,
      envMapIntensity: 0.04,
      side: THREE.DoubleSide,
    })
  );

  const snakeSaliva = reg(
    new THREE.MeshPhysicalMaterial({
      color: 0xe6f0f8,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: isSoftwareGl ? 0 : 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.68,
      envMapIntensity: 1.4,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const keycardGlow = reg(
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 1.65,
      roughness: 0.22,
      metalness: 0.6,
    })
  );

  // Weak cold-blue fluorescent tubes (natural glow, not overly bright)
  const emissiveFixture = reg(
    new THREE.MeshStandardMaterial({
      color: 0xaac4e0,
      emissive: 0x6f9ed8,
      emissiveIntensity: 0.54,
      roughness: 0.34,
      metalness: 0.1,
    })
  );

  // Warm tungsten/amber room light fixtures
  const warmFixture = reg(
    new THREE.MeshStandardMaterial({
      color: 0xe6c49a,
      emissive: 0xd48b48,
      emissiveIntensity: 0.58,
      roughness: 0.36,
      metalness: 0.08,
    })
  );

  // Dead / burned-out fluorescent ceiling housings
  const deadFixture = reg(
    new THREE.MeshStandardMaterial({
      color: 0x262d36,
      roughness: 0.62,
      metalness: 0.35,
    })
  );

  const emergencyLight = reg(
    new THREE.MeshStandardMaterial({
      color: 0xff3b3b,
      emissive: 0xdc2626,
      emissiveIntensity: 2.1,
      roughness: 0.3,
      metalness: 0.12,
    })
  );

  const elevatorSteel = reg(
    new THREE.MeshStandardMaterial({
      map: tex.brushedSteelColor,
      color: 0xb4bfc9,
      roughness: 0.28,
      metalness: 0.86,
      envMapIntensity: 1.45,
    })
  );

  const elevatorFloor = reg(
    new THREE.MeshStandardMaterial({
      color: 0x1a2028,
      roughness: 0.72,
      metalness: 0.18,
    })
  );

  const volumetricShaft = reg(
    new THREE.MeshBasicMaterial({
      map: tex.volumetricShaftTex,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    })
  );

  const dustParticle = reg(
    new THREE.PointsMaterial({
      map: tex.dustParticleTex,
      color: 0xcde2ff,
      size: 0.19,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    })
  );

  const exposedBrick = reg(
    new THREE.MeshStandardMaterial({
      map: tex.brickColor,
      normalMap: tex.brickNormal,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: tex.brickRough,
      roughness: 0.96,
      metalness: 0.02,
      envMapIntensity: 0.16,
    })
  );

  const rustMetal = reg(
    new THREE.MeshStandardMaterial({
      map: tex.rustMetalColor,
      roughnessMap: tex.rustMetalRough,
      roughness: 0.88,
      metalness: 0.56,
      envMapIntensity: 0.45,
    })
  );

  const waterPuddle = reg(
    new THREE.MeshStandardMaterial({
      color: 0x0b1218,
      normalMap: tex.puddleNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.08,
      metalness: 0.18,
      transparent: true,
      opacity: 0.78,
      envMapIntensity: 1.25,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const tatteredCurtain = reg(
    new THREE.MeshStandardMaterial({
      map: tex.curtainColor,
      alphaTest: 0.25,
      transparent: true,
      side: THREE.DoubleSide,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.14,
    })
  );

  const brokenGlass = reg(
    new THREE.MeshStandardMaterial({
      color: 0x9ac0da,
      roughness: 0.08,
      metalness: isSoftwareGl ? 0.12 : 0.34,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      envMapIntensity: 0.95,
      depthWrite: false,
    })
  );

  const clawDarkInterior = reg(
    new THREE.MeshStandardMaterial({
      color: 0x161414,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.08,
    })
  );

  const sparkParticle = reg(
    new THREE.PointsMaterial({
      map: tex.sparkTex,
      color: 0xffe4a8,
      size: 0.28,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    })
  );

  const bark = reg(
    new THREE.MeshStandardMaterial({
      color: 0x3b2c1e,
      roughness: 0.92,
      metalness: 0.0,
    })
  );

  const foliage = reg(
    new THREE.MeshStandardMaterial({
      color: 0x244222,
      roughness: 0.85,
      metalness: 0.0,
    })
  );

  const notebookCover = reg(
    new THREE.MeshStandardMaterial({
      map: tex.notebookCoverTex,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.16,
    })
  );

  const floorGrimeDecal = reg(
    new THREE.MeshStandardMaterial({
      map: tex.floorGrimeTex,
      transparent: true,
      alphaTest: 0.02,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.08,
    })
  );

  const cobweb = reg(
    new THREE.MeshStandardMaterial({
      map: tex.cobwebTex,
      color: 0xd4d8dc,
      transparent: true,
      alphaTest: 0.03,
      depthWrite: false,
      side: THREE.DoubleSide,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.12,
    })
  );

  return {
    floorTerrazzo,
    wallPlaster,
    ceilingConcrete,
    ceilingTile,
    gymFloor,
    oakWood,
    darkSteel,
    brushedBrass,
    lockerSteel,
    doorWood,
    exitDoorSteel,
    courtyardStone,
    grassGround,
    glassPane,
    chalkboard,
    labTile,
    ivyLeaf,
    vineBark,
    mossCluster,
    wallDrawing,
    wallDrawing2,
    garbageBag,
    trashScrap,
    debrisPaper,
    debrisPlaster,
    exposedCable,
    contactAO,
    lightPool,
    mistLayer,
    snakeBody,
    snakeBelly,
    snakeSpike,
    snakeEye,
    snakeFang,
    snakeMouth,
    snakeGums,
    snakeThroatDark,
    snakeSaliva,
    keycardGlow,
    emissiveFixture,
    warmFixture,
    deadFixture,
    emergencyLight,
    elevatorSteel,
    elevatorFloor,
    volumetricShaft,
    dustParticle,
    exposedBrick,
    rustMetal,
    waterPuddle,
    tatteredCurtain,
    brokenGlass,
    clawDarkInterior,
    sparkParticle,
    bark,
    foliage,
    notebookCover,
    floorGrimeDecal,
    cobweb,
    dispose: () => {
      mats.forEach((m) => m.dispose());
    },
  };
}
