import * as THREE from 'three';
import { GraphicsQuality } from '../types';

const _toEye = new THREE.Vector3();

function createGiantRedEyeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Deep blood-black base fading into glowing crimson sclera on the front hemisphere (x: 64..192)
  ctx.fillStyle = '#090001';
  ctx.fillRect(0, 0, 256, 256);

  // Horizontal scale 0.5 compensates for equirectangular 2pi vs pi aspect around (128, 128)
  ctx.save();
  ctx.translate(128, 128);
  ctx.scale(0.5, 1.0);

  const scleraGrad = ctx.createRadialGradient(0, 0, 18, 0, 0, 118);
  scleraGrad.addColorStop(0.0, '#ff4038');
  scleraGrad.addColorStop(0.38, '#d90f19');
  scleraGrad.addColorStop(0.68, '#78040b');
  scleraGrad.addColorStop(0.92, '#220004');
  scleraGrad.addColorStop(1.0, '#070001');
  ctx.fillStyle = scleraGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 122, 0, Math.PI * 2);
  ctx.fill();

  // Branching dark bloodshot capillaries radiating across the glowing crimson sclera
  let seed = 918273;
  const rng = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let v = 0; v < 34; v++) {
    const baseAng = (v / 34) * Math.PI * 2 + (rng() - 0.5) * 0.14;
    let r = 114;
    let ang = baseAng;
    ctx.strokeStyle = v % 3 === 0 ? 'rgba(20, 0, 2, 0.72)' : 'rgba(60, 2, 6, 0.55)';
    ctx.lineWidth = 1.6 + rng() * 1.4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
    for (let step = 0; step < 5; step++) {
      r -= 12 + rng() * 6;
      ang += (rng() - 0.5) * 0.24;
      ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
    }
    ctx.stroke();
  }

  // Intense burning crimson iris ring with fine dark radial striations
  const irisGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, 56);
  irisGrad.addColorStop(0.0, '#ff9a78');
  irisGrad.addColorStop(0.28, '#ff2622');
  irisGrad.addColorStop(0.75, '#b80410');
  irisGrad.addColorStop(0.94, '#360005');
  irisGrad.addColorStop(1.0, 'rgba(36, 0, 5, 0)');
  ctx.fillStyle = irisGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 138, 108, 0.45)';
  ctx.lineWidth = 1.4;
  for (let a = 0; a < 36; a++) {
    const ang = (a / 36) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * 16, Math.sin(ang) * 16);
    ctx.lineTo(Math.cos(ang) * 52, Math.sin(ang) * 52);
    ctx.stroke();
  }

  // Piercing pitch-black slightly elongated supernatural pupil locking directly onto the player
  ctx.fillStyle = '#030001';
  ctx.beginPath();
  ctx.ellipse(0, 0, 14, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sharp inner fiery rim around the pupil
  ctx.strokeStyle = 'rgba(255, 165, 130, 0.72)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(0, 0, 15.5, 29.5, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * ONLY two enormous, terrifying 3D glowing red eyes suspended directly in the darkness
 * in front of the player's camera—zero head, face, body, or silhouette geometry.
 */
export class ShadowWatcher {
  public readonly root = new THREE.Group();
  public readonly headPivot = new THREE.Group();
  private readonly eyesGroup = new THREE.Group();
  public readonly position = this.root.position;
  public active = false;

  private eyeTex: THREE.CanvasTexture | null;
  private eyeMat: THREE.MeshStandardMaterial;
  private corneaMat: THREE.MeshStandardMaterial;
  private innerHaloMat: THREE.MeshBasicMaterial;
  private outerHaloMat: THREE.MeshBasicMaterial;
  private eyeLight: THREE.PointLight;
  private geos: THREE.BufferGeometry[] = [];
  private basePos = new THREE.Vector3();
  private baseScale = 1.0;
  private currentYaw = 0;
  private currentPitch = 0;
  private appearAge = 0;
  private activeDuration = 10.0;
  private allowPointLight = true;

  constructor(_castShadow = false) {
    this.root.visible = true;
    this.eyesGroup.visible = false;
    this.eyeTex = createGiantRedEyeTexture();

    this.eyeMat = new THREE.MeshStandardMaterial({
      color: 0x3a0004,
      map: this.eyeTex,
      emissiveMap: this.eyeTex,
      emissive: 0xff1c22,
      emissiveIntensity: 3.4,
      roughness: 0.14,
      metalness: 0.06,
      transparent: true,
      opacity: 1.0,
      fog: true,
    });

    this.corneaMat = new THREE.MeshStandardMaterial({
      color: 0x1a0002,
      emissive: 0x220004,
      emissiveIntensity: 0.28,
      roughness: 0.04,
      metalness: 0.18,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      fog: true,
    });

    this.innerHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff1c24,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
    });

    this.outerHaloMat = new THREE.MeshBasicMaterial({
      color: 0xc80814,
      transparent: true,
      opacity: 0.085,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
    });

    // Eye pivot sits at exact 3D eye-pair center (no torso, head, brow, or body geometry)
    this.headPivot.position.set(0, 0, 0);
    this.headPivot.add(this.eyesGroup);
    this.root.add(this.headPivot);

    // Rotate SphereGeometry so UV center (u=0.5, v=0.5) faces +Z directly toward the player
    const eyeballGeo = new THREE.SphereGeometry(0.215, 24, 18);
    eyeballGeo.rotateY(-Math.PI / 2);
    this.geos.push(eyeballGeo);

    const corneaGeo = new THREE.SphereGeometry(0.222, 18, 14);
    this.geos.push(corneaGeo);

    const innerHaloGeo = new THREE.SphereGeometry(0.30, 16, 12);
    this.geos.push(innerHaloGeo);

    const outerHaloGeo = new THREE.SphereGeometry(0.47, 14, 10);
    this.geos.push(outerHaloGeo);

    for (const sign of [-1, 1]) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(sign * 0.35, 0, 0);
      // Slightly predatory horizontal proportions while preserving true 3D spherical volume
      eyeGroup.scale.set(1.12, 0.94, 0.96);

      const eyeball = new THREE.Mesh(eyeballGeo, this.eyeMat);
      eyeball.castShadow = false;
      eyeball.receiveShadow = false;

      const cornea = new THREE.Mesh(corneaGeo, this.corneaMat);
      cornea.castShadow = false;
      cornea.receiveShadow = false;

      const innerHalo = new THREE.Mesh(innerHaloGeo, this.innerHaloMat);
      innerHalo.scale.set(1.06, 0.96, 0.72);
      innerHalo.castShadow = false;

      const outerHalo = new THREE.Mesh(outerHaloGeo, this.outerHaloMat);
      outerHalo.scale.set(1.14, 1.0, 0.68);
      outerHalo.castShadow = false;

      eyeGroup.add(eyeball, cornea, innerHalo, outerHalo);
      this.eyesGroup.add(eyeGroup);
    }

    // Subtle crimson illumination radiating forward into the dark room (kept .visible=allowPointLight permanently to avoid shader recompilation)
    this.eyeLight = new THREE.PointLight(0xff1620, 0, 6.8, 1.85);
    this.eyeLight.position.set(0, 0, 0.42);
    this.eyeLight.castShadow = false;
    this.eyeLight.visible = this.allowPointLight;
    this.headPivot.add(this.eyeLight);
    this.hide();
  }

  public setQuality(quality: GraphicsQuality, isSoftwareGl = false): void {
    this.allowPointLight = quality !== 'low' && !isSoftwareGl;
    this.eyeLight.visible = this.allowPointLight;
    if (!this.allowPointLight || !this.active) {
      this.eyeLight.intensity = 0;
    }
  }

  public setCastShadow(_enabled: boolean): void {
    // Disembodied floating eyes never cast body shadows
  }

  public showAt(
    worldPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    playerEyePos: THREE.Vector3,
    scale = 1.0,
    duration = 10.0
  ): void {
    this.basePos.copy(worldPos);
    this.baseScale = THREE.MathUtils.clamp(scale, 0.85, 2.35);
    this.activeDuration = Math.max(0.5, duration);
    this.root.position.copy(worldPos);
    this.root.scale.setScalar(this.baseScale);

    _toEye.subVectors(playerEyePos, worldPos);
    this.currentYaw = Math.atan2(_toEye.x, _toEye.z);
    const horiz = Math.hypot(_toEye.x, _toEye.z);
    this.currentPitch =
      horiz > 0.15 ? THREE.MathUtils.clamp(-Math.atan2(_toEye.y, horiz), -0.65, 0.65) : 0;

    this.root.rotation.set(0, this.currentYaw, 0);
    this.headPivot.rotation.set(this.currentPitch, 0, 0);
    this.appearAge = 0;
    this.active = true;
    this.eyesGroup.visible = true;
    this.update(0.016, 0, playerPos, playerEyePos, 0.05, this.activeDuration);
  }

  public hide(): void {
    this.active = false;
    this.eyesGroup.visible = false;
    this.eyeLight.intensity = 0;
    this.eyeMat.opacity = 0;
    this.eyeMat.emissiveIntensity = 0;
    this.corneaMat.opacity = 0;
    this.corneaMat.emissiveIntensity = 0;
    this.innerHaloMat.opacity = 0;
    this.outerHaloMat.opacity = 0;
  }

  public update(
    dt: number,
    elapsed: number,
    _playerPos: THREE.Vector3,
    playerEyePos: THREE.Vector3,
    blackoutElapsed: number,
    darkDuration: number
  ): void {
    if (!this.active) return;

    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.appearAge += safeDt;

    // Subtle suspended hover in darkness without drifting out of bounds
    const hoverY = Math.sin(elapsed * 1.55) * 0.032;
    const hoverX = Math.cos(elapsed * 1.05) * 0.018;
    this.root.position.set(this.basePos.x + hoverX, this.basePos.y + hoverY, this.basePos.z);

    // Subtle unsettling expansion/breathing scale pulse
    const breathScale = this.baseScale * (1 + Math.sin(elapsed * 2.4) * 0.024);
    this.root.scale.setScalar(breathScale);

    // Continuously stare straight into the player's camera
    _toEye.subVectors(playerEyePos, this.root.position);
    const desiredYaw = Math.atan2(_toEye.x, _toEye.z);
    let yawDiff = ((desiredYaw - this.currentYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.currentYaw += yawDiff * Math.min(1, safeDt * 14.0);
    this.root.rotation.set(0, this.currentYaw, 0);

    const horiz = Math.hypot(_toEye.x, _toEye.z);
    const targetPitch =
      horiz > 0.15 ? THREE.MathUtils.clamp(-Math.atan2(_toEye.y, horiz), -0.65, 0.65) : 0;
    this.currentPitch += (targetPitch - this.currentPitch) * Math.min(1, safeDt * 14.0);
    const eerieTilt = Math.sin(elapsed * 1.25) * 0.042;
    this.headPivot.rotation.set(this.currentPitch, 0, eerieTilt);

    // Smooth materialization & smooth vanish at end of event
    const effectiveDur = Math.min(darkDuration, this.activeDuration);
    let alpha = 1.0;
    if (this.appearAge < 0.22) {
      alpha = THREE.MathUtils.smoothstep(this.appearAge / 0.22, 0, 1);
    } else if (blackoutElapsed >= effectiveDur) {
      const fadeOut = (blackoutElapsed - effectiveDur) / 0.30;
      alpha = 1.0 - THREE.MathUtils.clamp(fadeOut, 0, 1);
    }

    if (alpha <= 0.005) {
      this.hide();
      return;
    }

    const pulse = 0.92 + Math.sin(elapsed * 4.4) * 0.12 + Math.sin(elapsed * 11.3) * 0.04;
    this.eyeMat.opacity = alpha;
    this.eyeMat.emissiveIntensity = 4.65 * alpha * pulse;
    this.corneaMat.opacity = 0.26 * alpha;
    this.corneaMat.emissiveIntensity = 0.34 * alpha;
    this.innerHaloMat.opacity = 0.28 * alpha * pulse;
    this.outerHaloMat.opacity = 0.11 * alpha * pulse;
    this.eyeLight.intensity = this.allowPointLight ? 1.55 * alpha * pulse : 0;
  }

  public dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.eyeTex?.dispose();
    this.eyeMat.dispose();
    this.corneaMat.dispose();
    this.innerHaloMat.dispose();
    this.outerHaloMat.dispose();
  }
}
