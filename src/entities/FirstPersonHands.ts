import * as THREE from 'three';

export type ViewmodelPose =
  | 'idle'
  | 'slash_left'
  | 'slash_right'
  | 'cleave_hold'
  | 'fire_charge'
  | 'fire_release'
  | 'world_chant'
  | 'world_release'
  | 'domain';

/**
 * Stylized 3D first-person Sukuna hands/forearms attached directly to the camera
 * when playing in First-Person (1P) mode.
 */
export class FirstPersonHands {
  public readonly group = new THREE.Group();
  private readonly leftHand: THREE.Group;
  private readonly rightHand: THREE.Group;
  private readonly flameBow: THREE.Group;
  private readonly cleaveOrb: THREE.Mesh;
  private readonly sleeveMat: THREE.MeshStandardMaterial;
  private readonly orbMat: THREE.MeshBasicMaterial;

  private pose: ViewmodelPose = 'idle';
  private poseTimer = 0;
  private bobPhase = 0;

  constructor() {
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xdfbaa4, roughness: 0.6 });
    const inkMat = new THREE.MeshBasicMaterial({ color: 0x110e14 });
    this.sleeveMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd6, roughness: 0.72 });

    const makeArm = (side: -1 | 1) => {
      const arm = new THREE.Group();
      const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.44), skinMat);
      forearm.position.set(0, 0, 0.18);
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.24), this.sleeveMat);
      sleeve.position.set(0, 0, 0.38);

      const band1 = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.118, 0.045), inkMat);
      band1.position.set(0, 0, 0.08);
      const band2 = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.118, 0.03), inkMat);
      band2.position.set(0, 0, 0.16);

      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.14), skinMat);
      palm.position.set(0, 0.01, -0.08);
      const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.038, 0.12), skinMat);
      fingers.position.set(-side * 0.01, 0.015, -0.19);

      arm.add(forearm, sleeve, band1, band2, palm, fingers);
      return arm;
    };

    this.leftHand = makeArm(-1);
    this.rightHand = makeArm(1);

    this.flameBow = new THREE.Group();
    const fireMat = new THREE.MeshBasicMaterial({
      color: 0xff6a1a,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xfff3c4,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
    });
    const bowArc = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.022, 6, 18, Math.PI), fireMat);
    bowArc.rotation.z = Math.PI / 2;
    bowArc.position.set(-0.08, -0.02, -0.52);

    const arrowShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.62, 6), coreMat);
    arrowShaft.rotation.x = Math.PI / 2;
    arrowShaft.position.set(0.02, -0.02, -0.5);

    const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 6), fireMat);
    arrowHead.rotation.x = -Math.PI / 2;
    arrowHead.position.set(0.02, -0.02, -0.82);

    this.flameBow.add(bowArc, arrowShaft, arrowHead);
    this.flameBow.visible = false;

    this.orbMat = new THREE.MeshBasicMaterial({
      color: 0xff2647,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    });
    this.cleaveOrb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), this.orbMat);
    this.cleaveOrb.position.set(0.14, -0.1, -0.55);
    this.cleaveOrb.visible = false;

    this.group.add(this.leftHand, this.rightHand, this.flameBow, this.cleaveOrb);
    this.group.visible = false;
  }

  public setSorcererTheme(sleeveHex: number, orbHex: number): void {
    this.sleeveMat.color.setHex(sleeveHex);
    this.orbMat.color.setHex(orbHex);
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public setPose(pose: ViewmodelPose): void {
    this.pose = pose;
    if (pose === 'slash_left' || pose === 'slash_right') {
      this.poseTimer = 0.2;
    } else if (pose === 'fire_release' || pose === 'world_release') {
      this.poseTimer = 0.28;
    } else if (pose === 'domain') {
      this.poseTimer = 0.85;
    } else if (pose === 'idle') {
      this.poseTimer = 0;
    }
  }

  public update(dt: number, isMoving: boolean, chargeProgress = 0): void {
    if (!this.group.visible) return;

    if (this.poseTimer > 0) {
      this.poseTimer -= dt;
      if (
        this.poseTimer <= 0 &&
        this.pose !== 'cleave_hold' &&
        this.pose !== 'fire_charge' &&
        this.pose !== 'world_chant'
      ) {
        this.pose = 'idle';
      }
    }

    this.bobPhase += dt * (isMoving ? 9.5 : 2.2);
    const bobX = Math.cos(this.bobPhase * 0.5) * (isMoving ? 0.018 : 0.005);
    const bobY = Math.sin(this.bobPhase) * (isMoving ? 0.02 : 0.006);

    // Default idle targets
    let lx = -0.34 + bobX;
    let ly = -0.3 + bobY;
    let lz = -0.42;
    let lrx = 0.18;
    let lry = 0.22;
    let lrz = -0.15;

    let rx = 0.34 + bobX;
    let ry = -0.3 + bobY;
    let rz = -0.42;
    let rrx = 0.18;
    let rry = -0.22;
    let rrz = 0.15;

    this.flameBow.visible = false;
    this.cleaveOrb.visible = false;

    switch (this.pose) {
      case 'slash_right':
        rx = 0.06;
        ry = -0.14;
        rz = -0.58;
        rrx = 0.05;
        rry = 0.65;
        rrz = -0.55;
        break;
      case 'slash_left':
        lx = -0.06;
        ly = -0.14;
        lz = -0.58;
        lrx = 0.05;
        lry = -0.65;
        lrz = 0.55;
        break;
      case 'cleave_hold':
        rx = 0.12 + (Math.random() - 0.5) * 0.015;
        ry = -0.12 + (Math.random() - 0.5) * 0.015;
        rz = -0.58 - chargeProgress * 0.06;
        rrx = 0.45;
        rry = -0.08;
        rrz = 0.05;
        lx = -0.38;
        ly = -0.36;
        this.cleaveOrb.visible = true;
        this.cleaveOrb.scale.setScalar(0.8 + chargeProgress * 1.1);
        break;
      case 'fire_charge':
        lx = -0.16;
        ly = -0.06;
        lz = -0.56;
        lrx = 0.1;
        lry = -0.15;
        rx = 0.24;
        ry = -0.06;
        rz = -0.32 + chargeProgress * 0.12;
        rrx = 0.05;
        rry = 0.2;
        this.flameBow.visible = true;
        this.flameBow.scale.setScalar(0.75 + chargeProgress * 0.45);
        break;
      case 'fire_release':
        lx = -0.24;
        ly = -0.12;
        lz = -0.52;
        rx = 0.14;
        ry = -0.08;
        rz = -0.62;
        break;
      case 'world_chant':
        lx = -0.09;
        ly = -0.16;
        lz = -0.48;
        lry = -0.45;
        rx = 0.09;
        ry = -0.12;
        rz = -0.54;
        rrx = 0.35;
        rry = 0.25;
        break;
      case 'world_release':
        rx = -0.06;
        ry = -0.08;
        rz = -0.64;
        rry = 0.8;
        rrz = -0.7;
        break;
      case 'domain':
        lx = -0.06;
        ly = -0.14;
        lz = -0.46;
        lry = -0.65;
        rx = 0.06;
        ry = -0.14;
        rz = -0.46;
        rry = 0.65;
        break;
      default:
        break;
    }

    const lerp = 1 - Math.exp(-18 * dt);
    this.leftHand.position.lerp(new THREE.Vector3(lx, ly, lz), lerp);
    this.leftHand.rotation.x = THREE.MathUtils.lerp(this.leftHand.rotation.x, lrx, lerp);
    this.leftHand.rotation.y = THREE.MathUtils.lerp(this.leftHand.rotation.y, lry, lerp);
    this.leftHand.rotation.z = THREE.MathUtils.lerp(this.leftHand.rotation.z, lrz, lerp);

    this.rightHand.position.lerp(new THREE.Vector3(rx, ry, rz), lerp);
    this.rightHand.rotation.x = THREE.MathUtils.lerp(this.rightHand.rotation.x, rrx, lerp);
    this.rightHand.rotation.y = THREE.MathUtils.lerp(this.rightHand.rotation.y, rry, lerp);
    this.rightHand.rotation.z = THREE.MathUtils.lerp(this.rightHand.rotation.z, rrz, lerp);
  }
}
