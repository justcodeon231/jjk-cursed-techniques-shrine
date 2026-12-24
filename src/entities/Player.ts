import * as THREE from 'three';
import type { ViewmodelPose } from './FirstPersonHands';

interface Afterimage {
  mesh: THREE.Mesh;
  life: number;
}

/**
 * Articulated Sukuna-inspired 3D character rig with movement physics,
 * Cursed Step dash (+ afterimages & i-frames), HP/CE pools, Binding Vow stat scaling,
 * and visibility toggle for First-Person mode.
 */
export class Player {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3(0, 0, 5);
  public readonly velocity = new THREE.Vector3();
  public facingYaw = 0;

  public maxHp = 100;
  public hp = 100;
  public maxCe = 100;
  public ce = 100;
  public infiniteCe = false;

  public dashCooldownMax = 0.85;
  public dashCooldown = 0;
  private dashTimer = 0;
  private readonly dashDir = new THREE.Vector3();
  private invulnTimer = 0;

  private pose: ViewmodelPose = 'idle';
  private poseTimer = 0;
  private walkPhase = 0;

  private readonly torso: THREE.Group;
  private readonly leftArm: THREE.Group;
  private readonly rightArm: THREE.Group;
  private readonly leftLeg: THREE.Group;
  private readonly rightLeg: THREE.Group;
  private readonly afterimages: Afterimage[] = [];
  private readonly afterimageGeo = new THREE.CapsuleGeometry(0.32, 1.15, 4, 8);

  constructor(private readonly scene: THREE.Scene) {
    this.group.position.copy(this.position);

    const haoriMat = new THREE.MeshStandardMaterial({ color: 0x15141c, roughness: 0.78 });
    const kimonoWhite = new THREE.MeshStandardMaterial({ color: 0xe6dfd6, roughness: 0.72 });
    const obiMat = new THREE.MeshStandardMaterial({ color: 0x9c1127, roughness: 0.55 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xdfbaa4, roughness: 0.65 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0xd98f88, roughness: 0.75 });
    const inkMat = new THREE.MeshBasicMaterial({ color: 0x121015 });

    this.leftLeg = new THREE.Group();
    this.leftLeg.position.set(-0.2, 0.86, 0);
    const lLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.86, 0.3), haoriMat);
    lLegMesh.position.y = -0.43;
    lLegMesh.castShadow = true;
    this.leftLeg.add(lLegMesh);

    this.rightLeg = new THREE.Group();
    this.rightLeg.position.set(0.2, 0.86, 0);
    const rLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.86, 0.3), haoriMat);
    rLegMesh.position.y = -0.43;
    rLegMesh.castShadow = true;
    this.rightLeg.add(rLegMesh);

    this.torso = new THREE.Group();
    this.torso.position.y = 0.9;
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.82, 0.38), kimonoWhite);
    chest.position.y = 0.42;
    chest.castShadow = true;
    const haoriCoat = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.8, 0.42), haoriMat);
    haoriCoat.position.set(0, 0.4, 0.04);
    haoriCoat.castShadow = true;
    const obi = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.18, 0.44), obiMat);
    obi.position.set(0, 0.04, 0);
    this.torso.add(chest, haoriCoat, obi);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.4), skinMat);
    head.position.set(0, 1.08, 0);
    head.castShadow = true;
    const hair = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.42, 7), hairMat);
    hair.position.set(0, 1.32, 0.04);
    hair.rotation.x = 0.25;
    const mark1 = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.05, 0.42), inkMat);
    mark1.position.set(0, 1.18, 0);
    this.torso.add(head, hair, mark1);

    const makeArm = (side: -1 | 1) => {
      const arm = new THREE.Group();
      arm.position.set(side * 0.48, 0.72, 0);
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.44, 0.26), kimonoWhite);
      sleeve.position.y = -0.18;
      sleeve.castShadow = true;
      const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.36, 0.18), skinMat);
      forearm.position.y = -0.52;
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.07, 0.19), inkMat);
      band.position.y = -0.45;
      arm.add(sleeve, forearm, band);
      return arm;
    };

    this.leftArm = makeArm(-1);
    this.rightArm = makeArm(1);
    this.torso.add(this.leftArm, this.rightArm);

    this.group.add(this.leftLeg, this.rightLeg, this.torso);
    this.scene.add(this.group);
  }

  public setBodyVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public applyStatLimits(maxHpMult: number, maxCeDelta: number, dashCooldownMult: number): void {
    this.maxHp = Math.max(50, Math.round(100 * maxHpMult));
    this.hp = Math.min(this.hp, this.maxHp);
    this.maxCe = Math.max(60, Math.round(100 + maxCeDelta));
    this.ce = Math.min(this.ce, this.maxCe);
    this.dashCooldownMax = Math.max(0.35, 0.85 * dashCooldownMult);
  }

  public isDashing(): boolean {
    return this.dashTimer > 0;
  }

  public getDashCooldownRatio(): number {
    return Math.max(0, this.dashCooldown / this.dashCooldownMax);
  }

  public getCastOrigin(): THREE.Vector3 {
    const right = new THREE.Vector3(Math.cos(this.facingYaw), 0, -Math.sin(this.facingYaw));
    const fwd = new THREE.Vector3(-Math.sin(this.facingYaw), 0, -Math.cos(this.facingYaw));
    return new THREE.Vector3(this.position.x, this.position.y + 1.48, this.position.z)
      .addScaledVector(fwd, 0.72)
      .addScaledVector(right, 0.22);
  }

  public getForward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.facingYaw), 0, -Math.cos(this.facingYaw)).normalize();
  }

  public setPose(pose: ViewmodelPose): void {
    this.pose = pose;
    if (pose === 'slash_left' || pose === 'slash_right' || pose === 'fire_release' || pose === 'world_release') {
      this.poseTimer = 0.22;
    } else if (pose === 'domain') {
      this.poseTimer = 0.8;
    } else if (pose === 'idle') {
      this.poseTimer = 0;
    }
  }

  public tryDash(moveWorldDir: THREE.Vector3, camForward: THREE.Vector3): boolean {
    if (this.dashCooldown > 0 || this.dashTimer > 0) return false;
    this.dashDir.copy(moveWorldDir.lengthSq() > 0.01 ? moveWorldDir : camForward);
    this.dashDir.y = 0;
    this.dashDir.normalize();
    this.dashTimer = 0.2;
    this.invulnTimer = 0.3;
    this.dashCooldown = this.dashCooldownMax;
    this.spawnAfterimage();
    return true;
  }

  public snapToward(targetPos: THREE.Vector3, desiredDist: number, dt: number): void {
    const toTarget = new THREE.Vector3(
      targetPos.x - this.position.x,
      0,
      targetPos.z - this.position.z,
    );
    const dist = toTarget.length();
    if (dist > 0.01) {
      this.facingYaw = Math.atan2(-toTarget.x, -toTarget.z);
      if (dist > desiredDist) {
        toTarget.divideScalar(dist);
        const step = Math.min(dist - desiredDist, 14 * dt);
        this.position.addScaledVector(toTarget, step);
      }
    }
  }

  public consumeCe(amount: number): boolean {
    if (this.infiniteCe) return true;
    if (this.ce < amount) return false;
    this.ce = Math.max(0, this.ce - amount);
    return true;
  }

  public refundCe(amount: number): void {
    this.ce = Math.min(this.maxCe, this.ce + amount);
  }

  public takeDamage(amount: number): boolean {
    if (this.invulnTimer > 0 || this.hp <= 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = 0.28;
    return true;
  }

  public heal(amount: number): void {
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  public update(
    dt: number,
    moveInputX: number,
    moveInputZ: number,
    camYaw: number,
    arenaHalfSize: number,
    isCleaveHolding: boolean,
    ceRegenMult = 1,
    speedMult = 1,
  ): void {
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);

    if (!this.infiniteCe) {
      this.ce = Math.min(this.maxCe, this.ce + 15.5 * ceRegenMult * dt);
    } else {
      this.ce = this.maxCe;
    }

    const fwdX = -Math.sin(camYaw);
    const fwdZ = -Math.cos(camYaw);
    const rightX = Math.cos(camYaw);
    const rightZ = -Math.sin(camYaw);

    const worldMoveX = rightX * moveInputX - fwdX * moveInputZ;
    const worldMoveZ = rightZ * moveInputX - fwdZ * moveInputZ;
    const moveMag = Math.hypot(worldMoveX, worldMoveZ);

    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.position.x += this.dashDir.x * 23 * speedMult * dt;
      this.position.z += this.dashDir.z * 23 * speedMult * dt;
      if (Math.random() < 0.5) this.spawnAfterimage();
    } else {
      const speed = (isCleaveHolding ? 2.5 : 8.6) * speedMult;
      if (moveMag > 0.02) {
        const nx = worldMoveX / Math.max(1, moveMag);
        const nz = worldMoveZ / Math.max(1, moveMag);
        this.position.x += nx * speed * dt;
        this.position.z += nz * speed * dt;
        this.walkPhase += dt * (isCleaveHolding ? 4 : 11);
      } else {
        this.walkPhase = 0;
      }
    }

    const lim = arenaHalfSize - 1.1;
    this.position.x = Math.max(-lim, Math.min(lim, this.position.x));
    this.position.z = Math.max(-lim, Math.min(lim, this.position.z));

    if (!isCleaveHolding) {
      let diff = camYaw - this.facingYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.facingYaw += diff * Math.min(1, dt * 14);
    }

    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;

    const swing = Math.sin(this.walkPhase) * 0.52 * Math.min(1, moveMag);
    this.leftLeg.rotation.x = swing;
    this.rightLeg.rotation.x = -swing;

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

    if (this.pose === 'slash_right' || this.pose === 'world_release') {
      this.rightArm.rotation.set(-1.35, -0.35, 0.45);
      this.leftArm.rotation.set(0.15, 0, -0.2);
    } else if (this.pose === 'slash_left') {
      this.leftArm.rotation.set(-1.35, 0.35, -0.45);
      this.rightArm.rotation.set(0.15, 0, 0.2);
    } else if (this.pose === 'cleave_hold') {
      this.rightArm.rotation.set(-1.55, 0.08, 0.1);
      this.leftArm.rotation.set(-0.6, 0.3, -0.25);
    } else if (this.pose === 'fire_charge') {
      this.leftArm.rotation.set(-1.45, 0.15, 0.2);
      this.rightArm.rotation.set(-1.1, -0.45, -0.3);
    } else if (this.pose === 'domain' || this.pose === 'world_chant') {
      this.rightArm.rotation.set(-1.15, -0.65, 0.1);
      this.leftArm.rotation.set(-1.15, 0.65, -0.1);
    } else {
      this.rightArm.rotation.set(-swing * 0.45, 0, 0.08);
      this.leftArm.rotation.set(swing * 0.45, 0, -0.08);
    }

    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const a = this.afterimages[i];
      a.life -= dt;
      if (a.mesh.material instanceof THREE.MeshBasicMaterial) {
        a.mesh.material.opacity = Math.max(0, (a.life / 0.24) * 0.36);
      }
      if (a.life <= 0) {
        this.scene.remove(a.mesh);
        if (a.mesh.material instanceof THREE.Material) a.mesh.material.dispose();
        this.afterimages.splice(i, 1);
      }
    }
  }

  private spawnAfterimage(): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xdc143c,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.afterimageGeo, mat);
    mesh.position.set(this.position.x, this.position.y + 1.0, this.position.z);
    this.scene.add(mesh);
    this.afterimages.push({ mesh, life: 0.24 });
  }

  public reset(): void {
    this.position.set(0, 0, 5);
    this.maxHp = 100;
    this.hp = 100;
    this.maxCe = 100;
    this.ce = 100;
    this.dashCooldownMax = 0.85;
    this.dashCooldown = 0;
    this.dashTimer = 0;
    this.invulnTimer = 0;
    this.pose = 'idle';
    this.poseTimer = 0;
    this.group.position.copy(this.position);
    for (const a of this.afterimages) this.scene.remove(a.mesh);
    this.afterimages.length = 0;
  }
}
