import * as THREE from 'three';

export type CaptureAvatarPhase = 'lift' | 'ascent' | 'fall' | 'catch';

export class PlayerCharacterModel {
  public readonly root = new THREE.Group();

  private bodyPivot = new THREE.Group();
  private headPivot = new THREE.Group();
  private leftArmPivot = new THREE.Group();
  private leftForearmPivot = new THREE.Group();
  private rightArmPivot = new THREE.Group();
  private rightForearmPivot = new THREE.Group();
  private leftLegPivot = new THREE.Group();
  private leftShinPivot = new THREE.Group();
  private rightLegPivot = new THREE.Group();
  private rightShinPivot = new THREE.Group();

  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];

  constructor() {
    this.root.visible = false;

    const jacketMat = new THREE.MeshStandardMaterial({
      color: 0x263242,
      roughness: 0.84,
      metalness: 0.04,
    });
    const shirtMat = new THREE.MeshStandardMaterial({
      color: 0x8e99a6,
      roughness: 0.86,
      metalness: 0.02,
    });
    const jeansMat = new THREE.MeshStandardMaterial({
      color: 0x1d2633,
      roughness: 0.88,
      metalness: 0.03,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xc99c80,
      roughness: 0.72,
      metalness: 0.02,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x171412,
      roughness: 0.85,
      metalness: 0.05,
    });
    const bootMat = new THREE.MeshStandardMaterial({
      color: 0x161414,
      roughness: 0.68,
      metalness: 0.12,
    });
    const torchBodyMat = new THREE.MeshStandardMaterial({
      color: 0x24282e,
      roughness: 0.42,
      metalness: 0.65,
    });
    const torchLensMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d6,
      emissive: 0xffdf9e,
      emissiveIntensity: 1.8,
      roughness: 0.25,
    });

    this.mats.push(
      jacketMat,
      shirtMat,
      jeansMat,
      skinMat,
      hairMat,
      bootMat,
      torchBodyMat,
      torchLensMat
    );

    const track = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geos.push(g);
      return g;
    };

    const addPart = (
      parent: THREE.Object3D,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0,
      sx = 1,
      sy = 1,
      sz = 1
    ): THREE.Mesh => {
      const m = new THREE.Mesh(track(geo), mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // Pivot centered near torso center-of-mass (~0.98m above feet) so aerial pitch/tumble spins naturally
    this.bodyPivot.position.set(0, 0, 0);
    this.root.add(this.bodyPivot);

    // Sculpted Torso Jacket & Chest Collar
    addPart(
      this.bodyPivot,
      new THREE.CapsuleGeometry(0.16, 0.34, 6, 12),
      jacketMat,
      0,
      0.06,
      0,
      0,
      0,
      0,
      1.16,
      1.0,
      0.74
    );
    addPart(
      this.bodyPivot,
      new THREE.CapsuleGeometry(0.08, 0.12, 4, 8),
      shirtMat,
      0,
      0.24,
      0.04,
      0,
      0,
      0,
      1.0,
      1.0,
      0.78
    );
    // Hips / Waist
    addPart(
      this.bodyPivot,
      new THREE.CapsuleGeometry(0.145, 0.14, 5, 10),
      jeansMat,
      0,
      -0.16,
      0,
      0,
      0,
      0,
      1.08,
      1.0,
      0.76
    );

    // Neck & Head
    this.headPivot.position.set(0, 0.34, 0);
    this.bodyPivot.add(this.headPivot);
    addPart(this.headPivot, new THREE.CapsuleGeometry(0.048, 0.08, 4, 8), skinMat, 0, 0.03, 0);
    addPart(
      this.headPivot,
      new THREE.SphereGeometry(0.112, 12, 10),
      skinMat,
      0,
      0.14,
      0.01,
      0,
      0,
      0,
      0.92,
      1.08,
      0.98
    );
    // Hair cap
    addPart(
      this.headPivot,
      new THREE.SphereGeometry(0.118, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62),
      hairMat,
      0,
      0.155,
      -0.01,
      -0.16,
      0,
      0,
      0.94,
      1.04,
      1.0
    );

    // Left Arm + Forearm
    this.leftArmPivot.position.set(-0.22, 0.23, 0);
    this.bodyPivot.add(this.leftArmPivot);
    addPart(this.leftArmPivot, new THREE.CapsuleGeometry(0.048, 0.20, 4, 8), jacketMat, 0, -0.12, 0);
    this.leftForearmPivot.position.set(0, -0.24, 0);
    this.leftArmPivot.add(this.leftForearmPivot);
    addPart(this.leftForearmPivot, new THREE.CapsuleGeometry(0.038, 0.19, 4, 8), jacketMat, 0, -0.11, 0);
    addPart(this.leftForearmPivot, new THREE.SphereGeometry(0.042, 8, 6), skinMat, 0, -0.24, 0);

    // Right Arm + Forearm + Handheld Flashlight
    this.rightArmPivot.position.set(0.22, 0.23, 0);
    this.bodyPivot.add(this.rightArmPivot);
    addPart(this.rightArmPivot, new THREE.CapsuleGeometry(0.048, 0.20, 4, 8), jacketMat, 0, -0.12, 0);
    this.rightForearmPivot.position.set(0, -0.24, 0);
    this.rightArmPivot.add(this.rightForearmPivot);
    addPart(this.rightForearmPivot, new THREE.CapsuleGeometry(0.038, 0.19, 4, 8), jacketMat, 0, -0.11, 0);
    addPart(this.rightForearmPivot, new THREE.SphereGeometry(0.042, 8, 6), skinMat, 0, -0.24, 0);
    // Flashlight gripped in right hand
    addPart(
      this.rightForearmPivot,
      new THREE.CylinderGeometry(0.022, 0.018, 0.18, 8),
      torchBodyMat,
      0,
      -0.25,
      0.06,
      Math.PI * 0.5,
      0,
      0
    );
    addPart(
      this.rightForearmPivot,
      new THREE.CylinderGeometry(0.024, 0.024, 0.02, 8),
      torchLensMat,
      0,
      -0.25,
      0.15,
      Math.PI * 0.5,
      0,
      0
    );

    // Left Leg + Shin + Boot
    this.leftLegPivot.position.set(-0.095, -0.22, 0);
    this.bodyPivot.add(this.leftLegPivot);
    addPart(this.leftLegPivot, new THREE.CapsuleGeometry(0.064, 0.28, 4, 8), jeansMat, 0, -0.18, 0);
    this.leftShinPivot.position.set(0, -0.35, 0);
    this.leftLegPivot.add(this.leftShinPivot);
    addPart(this.leftShinPivot, new THREE.CapsuleGeometry(0.052, 0.27, 4, 8), jeansMat, 0, -0.17, 0);
    addPart(
      this.leftShinPivot,
      new THREE.CapsuleGeometry(0.048, 0.11, 4, 8),
      bootMat,
      0,
      -0.34,
      0.04,
      Math.PI * 0.45,
      0,
      0
    );

    // Right Leg + Shin + Boot
    this.rightLegPivot.position.set(0.095, -0.22, 0);
    this.bodyPivot.add(this.rightLegPivot);
    addPart(this.rightLegPivot, new THREE.CapsuleGeometry(0.064, 0.28, 4, 8), jeansMat, 0, -0.18, 0);
    this.rightShinPivot.position.set(0, -0.35, 0);
    this.rightLegPivot.add(this.rightShinPivot);
    addPart(this.rightShinPivot, new THREE.CapsuleGeometry(0.052, 0.27, 4, 8), jeansMat, 0, -0.17, 0);
    addPart(
      this.rightShinPivot,
      new THREE.CapsuleGeometry(0.048, 0.11, 4, 8),
      bootMat,
      0,
      -0.34,
      0.04,
      Math.PI * 0.45,
      0,
      0
    );
  }

  public setHidden(): void {
    this.root.visible = false;
  }

  public updateCapturePose(
    phase: CaptureAvatarPhase,
    u: number,
    elapsed: number,
    facingYaw: number
  ): void {
    this.root.visible = true;
    const t = Math.max(0, Math.min(1, u));

    if (phase === 'lift') {
      // Jerks gripped off feet, arching backward as jaws hoist upward
      this.root.rotation.set(
        THREE.MathUtils.lerp(-0.10, 0.42, t),
        facingYaw,
        Math.sin(elapsed * 11) * 0.14
      );
      this.headPivot.rotation.set(-0.28, Math.sin(elapsed * 9) * 0.22, 0);
      this.leftArmPivot.rotation.set(-1.35 + Math.sin(elapsed * 16) * 0.35, 0, -0.55);
      this.rightArmPivot.rotation.set(-1.25 - Math.sin(elapsed * 15) * 0.35, 0, 0.55);
      this.leftForearmPivot.rotation.set(-0.8, 0, 0);
      this.rightForearmPivot.rotation.set(-0.7, 0, 0);
      this.leftLegPivot.rotation.set(0.32 + Math.sin(elapsed * 18) * 0.35, 0, -0.12);
      this.rightLegPivot.rotation.set(-0.18 - Math.sin(elapsed * 18) * 0.35, 0, 0.12);
      this.leftShinPivot.rotation.set(0.75, 0, 0);
      this.rightShinPivot.rotation.set(0.55, 0, 0);
    } else if (phase === 'ascent') {
      // Hurling skyward with tumbling pitch & windmilling limbs
      this.root.rotation.set(
        0.42 + t * Math.PI * 1.45,
        facingYaw + t * 0.85,
        Math.sin(t * Math.PI * 2) * 0.45
      );
      this.headPivot.rotation.set(0.35, Math.sin(elapsed * 12) * 0.30, 0);
      const flail = Math.sin(elapsed * 19);
      this.leftArmPivot.rotation.set(-2.2 + flail * 0.65, 0, -0.75);
      this.rightArmPivot.rotation.set(-2.0 - flail * 0.65, 0, 0.75);
      this.leftForearmPivot.rotation.set(-0.45, 0, 0);
      this.rightForearmPivot.rotation.set(-0.55, 0, 0);
      this.leftLegPivot.rotation.set(0.55 - flail * 0.48, 0, -0.18);
      this.rightLegPivot.rotation.set(0.25 + flail * 0.48, 0, 0.18);
      this.leftShinPivot.rotation.set(0.65 + Math.max(0, flail) * 0.4, 0, 0);
      this.rightShinPivot.rotation.set(0.65 + Math.max(0, -flail) * 0.4, 0, 0);
    } else if (phase === 'fall') {
      // Falling chest-down/helpless toward open crimson serpent jaws underneath!
      const flail = Math.sin(elapsed * 22);
      this.root.rotation.set(
        THREE.MathUtils.lerp(1.85, 2.38, t) + Math.sin(elapsed * 8) * 0.12,
        facingYaw + 0.85 + Math.sin(elapsed * 6) * 0.18,
        Math.cos(elapsed * 9) * 0.25
      );
      // Craning neck to see jaws below
      this.headPivot.rotation.set(-0.52, Math.sin(elapsed * 10) * 0.25, 0);
      this.leftArmPivot.rotation.set(-2.35 + flail * 0.55, 0, -0.95);
      this.rightArmPivot.rotation.set(-2.15 - flail * 0.55, 0, 0.95);
      this.leftForearmPivot.rotation.set(-0.35, 0, 0);
      this.rightForearmPivot.rotation.set(-0.45, 0, 0);
      this.leftLegPivot.rotation.set(-0.35 + flail * 0.52, 0, -0.22);
      this.rightLegPivot.rotation.set(-0.35 - flail * 0.52, 0, 0.22);
      this.leftShinPivot.rotation.set(0.45, 0, 0);
      this.rightShinPivot.rotation.set(0.45, 0, 0);
    } else {
      // Mid-air catch: collapsing into clamping jaws
      this.root.rotation.set(
        2.45 + t * 0.35,
        facingYaw + 0.85,
        0.18 * (1 - t)
      );
      this.leftArmPivot.rotation.set(-0.9, 0, -0.35);
      this.rightArmPivot.rotation.set(-0.85, 0, 0.35);
      this.leftLegPivot.rotation.set(0.4, 0, -0.1);
      this.rightLegPivot.rotation.set(0.4, 0, 0.1);
    }
  }

  public dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
  }
}
