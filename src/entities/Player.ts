import * as THREE from 'three';
import { GlbModelLoader, type LoadedGlbCharacter } from '../rendering/GlbModelLoader';
import { buildAnatomicalHumanoid, type ArticulatedHumanoid } from '../rendering/HumanoidRigBuilder';
import type { SorcererId } from '../techniques/CursedTechnique';
import { createFresnelBarrierMaterial } from '../vfx/CursedShaders';
import type { ViewmodelPose } from './FirstPersonHands';

interface Afterimage {
  mesh: THREE.Mesh;
  life: number;
}

const SORCERER_PALETTES: Record<
  SorcererId,
  { coat: number; inner: number; sash: number; hair: number; accent: number; blindfold?: boolean; hood?: boolean }
> = {
  sukuna: { coat: 0xe6dfd6, inner: 0x15141c, sash: 0x9c1127, hair: 0xd98f88, accent: 0xdc143c },
  yuji: { coat: 0xebe8e0, inner: 0x181820, sash: 0xdc143c, hair: 0xe2928c, accent: 0xff2647, hood: true },
  gojo: { coat: 0x0f1420, inner: 0x161c2d, sash: 0x38bdf8, hair: 0xf4f7ff, accent: 0x38bdf8, blindfold: true },
  megumi: { coat: 0x111726, inner: 0x182034, sash: 0x4f46e5, hair: 0x12151e, accent: 0x6366f1 },
  geto: { coat: 0x131118, inner: 0x1c1820, sash: 0xd4a438, hair: 0x111116, accent: 0xeab308 },
};

/**
 * Photorealistic articulated 3D Sorcerer rig built with smooth LatheGeometry/CapsuleGeometry
 * anatomy, PBR fabric/skin/silver materials, 2-bone elbow & knee animation, Fresnel Infinity
 * shield, and optional drop-in `.glb` SkinnedMesh + AnimationMixer support.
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
  private shieldTimer = 0;

  private pose: ViewmodelPose = 'idle';
  private poseTimer = 0;
  private walkPhase = 0;
  private leanPitch = 0;
  private leanRoll = 0;
  private torsoTwist = 0;
  private recoil = 0;
  private currentSorcerer: SorcererId = 'sukuna';

  public isFlying = false;
  private hoverTime = 0;
  public simpleDomainActive = false;
  public simpleDomainRemaining = 0;
  public simpleDomainCooldown = 0;
  public readonly simpleDomainRadius = 6.2;
  private readonly simpleDomainCounterCds = new Map<string, number>();

  private readonly rig: ArticulatedHumanoid;
  private readonly torso: THREE.Group;
  private readonly leftArm: THREE.Group;
  private readonly rightArm: THREE.Group;
  private readonly leftLeg: THREE.Group;
  private readonly rightLeg: THREE.Group;
  private readonly coatMat: THREE.MeshStandardMaterial;
  private readonly innerMat: THREE.MeshStandardMaterial;
  private readonly sashMat: THREE.MeshStandardMaterial;
  private readonly hairMat: THREE.MeshStandardMaterial;
  private readonly blindfoldMesh: THREE.Mesh;
  private readonly hoodMesh: THREE.Mesh;
  private readonly gojoExtras = new THREE.Group();
  private readonly getoExtras = new THREE.Group();
  private readonly megumiExtras = new THREE.Group();
  private readonly yujiExtras = new THREE.Group();
  private readonly sukunaExtras = new THREE.Group();
  private readonly infinitySphere: THREE.Mesh;
  private readonly infinityMat: THREE.ShaderMaterial;
  private readonly flightHalo: THREE.Mesh;
  private readonly afterimages: Afterimage[] = [];
  private readonly afterimageGeo = new THREE.CapsuleGeometry(0.28, 1.15, 6, 12);
  private readonly glbLoader = new GlbModelLoader();
  private activeGlb: LoadedGlbCharacter | null = null;
  private readonly glbHolder = new THREE.Group();

  constructor(private readonly scene: THREE.Scene) {
    this.group.position.copy(this.position);

    this.rig = buildAnatomicalHumanoid({
      skinColor: 0xdfb8a0,
      coatColor: 0xe6dfd6,
      pantsColor: 0x15141c,
      bootColor: 0x101116,
      sashColor: 0x9c1127,
      hairColor: 0xd98f88,
      emissiveAccent: 0xdc143c,
      scale: 1.06,
    });
    this.torso = this.rig.torso;
    this.leftArm = this.rig.leftShoulder;
    this.rightArm = this.rig.rightShoulder;
    this.leftLeg = this.rig.leftHip;
    this.rightLeg = this.rig.rightHip;
    this.coatMat = this.rig.materials.coat;
    this.innerMat = this.rig.materials.pants;
    this.sashMat = this.rig.materials.sash;
    this.hairMat = this.rig.materials.hair;
    const silverMat = this.rig.materials.silver;

    const inkMat = new THREE.MeshStandardMaterial({ color: 0x0e0d12, roughness: 0.72, metalness: 0.08 });
    const goldKesaMat = new THREE.MeshStandardMaterial({
      color: 0xd9a84e,
      metalness: 0.52,
      roughness: 0.34,
    });

    // Sculpted layered hair crown on headGroup
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.146, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), this.hairMat);
    hairCap.position.set(0, 0.21, 0.005);
    this.rig.headGroup.add(hairCap);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const lock = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.17, 7), this.hairMat);
      lock.position.set(Math.cos(a) * 0.09, 0.31, Math.sin(a) * 0.08 + 0.02);
      lock.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
      this.rig.headGroup.add(lock);
    }

    // Gojo curved blindfold + spiky metallic silver-white hair + floating Limitless silver octahedrons
    this.blindfoldMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.132, 0.072, 18), inkMat);
    this.blindfoldMesh.scale.set(0.92, 1, 1.02);
    this.blindfoldMesh.position.set(0, 0.205, 0.012);
    this.blindfoldMesh.visible = false;
    this.rig.headGroup.add(this.blindfoldMesh);

    const silverHairMat = new THREE.MeshStandardMaterial({
      color: 0xf4f8ff,
      metalness: 0.38,
      roughness: 0.28,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.18,
    });
    for (const [sx, rz, sz] of [
      [-0.075, 0.35, 0.0],
      [0, 0, -0.02],
      [0.075, -0.35, 0.0],
      [-0.04, 0.2, 0.05],
      [0.04, -0.2, 0.05],
    ]) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.21, 8), silverHairMat);
      spike.position.set(sx, 0.36, sz);
      spike.rotation.z = rz;
      this.gojoExtras.add(spike);
    }
    const gojoOrbL = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), silverMat);
    gojoOrbL.position.set(-0.36, 0.56, 0.06);
    const gojoOrbR = gojoOrbL.clone();
    gojoOrbR.position.x = 0.36;
    this.gojoExtras.add(gojoOrbL, gojoOrbR);
    this.gojoExtras.visible = false;

    // Modulo Yuji sculpted parka hood + crimson scarf + silver belt buckle
    this.hoodMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.21, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.72),
      new THREE.MeshStandardMaterial({ color: 0xedeae2, roughness: 0.75 }),
    );
    this.hoodMesh.position.set(0, 0.22, 0.03);
    this.hoodMesh.visible = false;
    this.rig.headGroup.add(this.hoodMesh);

    const yujiScarf = new THREE.Mesh(
      new THREE.TorusGeometry(0.145, 0.042, 10, 18),
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.62 }),
    );
    yujiScarf.rotation.x = Math.PI / 2;
    yujiScarf.position.set(0, 0.61, 0.01);
    const yujiBuckle = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.016, 8, 20), silverMat);
    yujiBuckle.rotation.x = Math.PI / 2;
    yujiBuckle.position.set(0, 0.08, 0);
    this.yujiExtras.add(yujiScarf, yujiBuckle);
    this.yujiExtras.visible = false;

    // Megumi spiky obsidian hair + twin silver uniform clasps
    const megumiHairMat = new THREE.MeshStandardMaterial({ color: 0x0d1322, roughness: 0.58 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.2, 6), megumiHairMat);
      sp.position.set(Math.cos(a) * 0.11, 0.32, Math.sin(a) * 0.1);
      sp.rotation.set(Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.62);
      this.megumiExtras.add(sp);
    }
    const megumiClasp1 = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.025, 10), silverMat);
    megumiClasp1.rotation.x = Math.PI / 2;
    megumiClasp1.position.set(-0.08, 0.45, -0.15);
    const megumiClasp2 = megumiClasp1.clone();
    megumiClasp2.position.x = 0.08;
    this.megumiExtras.add(megumiClasp1, megumiClasp2);
    this.megumiExtras.visible = false;

    // Geto sculpted top-knot bun + draped gold Buddhist kesa sash + silver rings
    const getoBun = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 12), inkMat);
    getoBun.position.set(0, 0.28, 0.14);
    const kesa = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.048, 10, 22), goldKesaMat);
    kesa.position.set(0, 0.34, 0);
    kesa.rotation.set(0.32, 0.22, 0.72);
    const getoRingL = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.015, 8, 16), silverMat);
    getoRingL.position.set(-0.27, 0.54, 0);
    const getoRingR = getoRingL.clone();
    getoRingR.position.x = 0.27;
    this.getoExtras.add(kesa, getoRingL, getoRingR);
    this.rig.headGroup.add(getoBun);
    getoBun.name = 'geto_bun';
    getoBun.visible = false;
    this.getoExtras.visible = false;

    // Sukuna sculpted silver-edged kimono lapels & facial cursed markings
    const sukunaLapelL = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.36, 4, 10), silverMat);
    sukunaLapelL.position.set(-0.11, 0.36, -0.13);
    sukunaLapelL.rotation.z = -0.26;
    const sukunaLapelR = sukunaLapelL.clone();
    sukunaLapelR.position.x = 0.11;
    sukunaLapelR.rotation.z = 0.26;
    this.sukunaExtras.add(sukunaLapelL, sukunaLapelR);
    this.sukunaExtras.visible = true;

    this.rig.headGroup.add(this.gojoExtras.children[0] ? new THREE.Group() : new THREE.Group());
    // Attach head-space spikes vs torso-space extras cleanly
    this.torso.add(this.yujiExtras, this.getoExtras, this.sukunaExtras);
    this.rig.headGroup.add(this.gojoExtras, this.megumiExtras);

    // Live-action Fresnel Spatial Infinity Shield aura
    this.infinityMat = createFresnelBarrierMaterial(0x38bdf8, 0.52, 2.4);
    this.infinitySphere = new THREE.Mesh(new THREE.SphereGeometry(1.38, 28, 24), this.infinityMat);
    this.infinitySphere.position.y = 1.08;
    this.infinitySphere.visible = false;

    // Gojo Limitless Flight levitation wind ring beneath feet
    this.flightHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.92, 32),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.flightHalo.rotation.x = -Math.PI / 2;
    this.flightHalo.position.y = 0.08;
    this.flightHalo.visible = false;

    this.group.add(this.rig.root, this.glbHolder, this.infinitySphere, this.flightHalo);
    this.scene.add(this.group);
  }

  public setSorcererAppearance(id: SorcererId): void {
    this.currentSorcerer = id;
    if (id !== 'gojo' && this.isFlying) {
      this.isFlying = false;
      this.position.y = 0;
      this.flightHalo.visible = false;
    }
    const p = SORCERER_PALETTES[id];
    this.coatMat.color.setHex(p.coat);
    this.innerMat.color.setHex(p.inner);
    this.sashMat.color.setHex(p.sash);
    this.sashMat.emissive.setHex(p.accent);
    this.hairMat.color.setHex(p.hair);
    this.blindfoldMesh.visible = Boolean(p.blindfold);
    this.hoodMesh.visible = Boolean(p.hood);
    this.gojoExtras.visible = id === 'gojo';
    this.yujiExtras.visible = id === 'yuji';
    this.megumiExtras.visible = id === 'megumi';
    this.getoExtras.visible = id === 'geto';
    const bun = this.rig.headGroup.getObjectByName('geto_bun');
    if (bun) bun.visible = id === 'geto';
    this.sukunaExtras.visible = id === 'sukuna';

    // Attempt optional drop-in photorealistic `.glb` SkinnedMesh replacement if user placed one in /public/models/
    this.glbHolder.clear();
    this.activeGlb = null;
    this.rig.root.visible = true;
    void this.glbLoader.loadOptionalCharacter(id, 1.84).then((loaded) => {
      if (!loaded || this.currentSorcerer !== id) return;
      this.activeGlb = loaded;
      this.glbHolder.clear();
      this.glbHolder.add(loaded.scene);
      this.rig.root.visible = false;
    });
  }

  public canFly(): boolean {
    return this.currentSorcerer === 'gojo';
  }

  public toggleFlight(): boolean {
    if (!this.canFly()) return false;
    this.isFlying = !this.isFlying;
    if (this.isFlying && this.position.y < 2.2) {
      this.position.y = 2.6;
    }
    return this.isFlying;
  }

  public activateSimpleDomain(): boolean {
    if (this.simpleDomainActive || this.simpleDomainCooldown > 0) return false;
    if (!this.consumeCe(20)) return false;
    this.simpleDomainActive = true;
    this.simpleDomainRemaining = 7.0;
    this.simpleDomainCooldown = 15.0;
    this.simpleDomainCounterCds.clear();
    return true;
  }

  public updateSimpleDomainAutoCounter(
    dt: number,
    targets: import('../techniques/CursedTechnique').CombatTarget[],
    onCounter: (target: import('../techniques/CursedTechnique').CombatTarget, damage: number) => void,
  ): void {
    for (const [id, cd] of this.simpleDomainCounterCds.entries()) {
      const next = cd - dt;
      if (next <= 0) this.simpleDomainCounterCds.delete(id);
      else this.simpleDomainCounterCds.set(id, next);
    }
    if (!this.simpleDomainActive) return;

    const counterDmg = this.currentSorcerer === 'gojo' ? 80 : 60;
    for (const t of targets) {
      if (!t.isAlive || t.isPillar) continue;
      if (this.simpleDomainCounterCds.has(t.id)) continue;
      const dx = t.position.x - this.position.x;
      const dz = t.position.z - this.position.z;
      const dist = Math.max(0, Math.hypot(dx, dz) - t.radius);
      if (dist <= this.simpleDomainRadius) {
        this.simpleDomainCounterCds.set(t.id, 0.42);
        onCounter(t, counterDmg);
      }
    }
  }

  public setBodyVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public setInvulnerable(durationSec: number): void {
    this.invulnTimer = Math.max(this.invulnTimer, durationSec);
    this.shieldTimer = Math.max(this.shieldTimer, durationSec);
  }

  public triggerRecoil(strength: number): void {
    this.recoil = Math.min(0.65, this.recoil + strength);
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
    if (pose === 'slash_right' || pose === 'world_release') {
      this.poseTimer = 0.22;
      this.torsoTwist = 0.42;
    } else if (pose === 'slash_left') {
      this.poseTimer = 0.22;
      this.torsoTwist = -0.42;
    } else if (pose === 'fire_release') {
      this.poseTimer = 0.26;
      this.recoil = Math.max(this.recoil, 0.35);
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
    this.invulnTimer = Math.max(this.invulnTimer, 0.3);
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
    const effective = this.simpleDomainActive ? Math.max(1, Math.round(amount * 0.35)) : amount;
    this.hp = Math.max(0, this.hp - effective);
    this.invulnTimer = 0.28;
    this.recoil = Math.min(0.55, this.recoil + 0.32);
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
    isInfiniteArena = false,
    camPitch = 0,
    ascendInput = 0,
  ): void {
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.shieldTimer = Math.max(0, this.shieldTimer - dt);
    this.simpleDomainCooldown = Math.max(0, this.simpleDomainCooldown - dt);
    if (this.simpleDomainActive) {
      this.simpleDomainRemaining -= dt;
      if (this.simpleDomainRemaining <= 0) {
        this.simpleDomainActive = false;
        this.simpleDomainRemaining = 0;
      }
    }

    this.infinitySphere.visible = this.shieldTimer > 0;
    if (this.infinitySphere.visible) {
      this.infinitySphere.rotation.y += dt * 1.4;
    }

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
      this.position.x += this.dashDir.x * 24 * speedMult * dt;
      this.position.z += this.dashDir.z * 24 * speedMult * dt;
      if (Math.random() < 0.5) this.spawnAfterimage();
    } else {
      const speed = (this.isFlying ? 12.8 : isCleaveHolding ? 2.6 : 9.0) * speedMult;
      if (moveMag > 0.02) {
        const nx = worldMoveX / Math.max(1, moveMag);
        const nz = worldMoveZ / Math.max(1, moveMag);
        this.position.x += nx * speed * dt;
        this.position.z += nz * speed * dt;
        this.walkPhase += dt * (isCleaveHolding ? 4 : 12);
      } else {
        this.walkPhase = 0;
      }
    }

    // Gojo Limitless Flight (3D look-vector flight + gentle levitation hover)
    if (this.isFlying && this.canFly()) {
      this.hoverTime += dt;
      const lookVert = -moveInputZ * -Math.sin(camPitch) * 11.5 * speedMult;
      const keyVert = ascendInput * 10.5;
      this.position.y += (lookVert + keyVert) * dt;
      if (this.position.y > 34) this.position.y = 34;
      if (this.position.y <= 0.04 && (ascendInput < 0 || lookVert < -1.2)) {
        this.position.y = 0;
        this.isFlying = false;
      } else if (this.position.y < 0.65) {
        this.position.y = 0.65;
      }
      this.flightHalo.visible = this.isFlying;
      this.flightHalo.rotation.z += dt * 2.2;
    } else {
      this.flightHalo.visible = false;
      if (this.position.y > 0) {
        this.position.y = Math.max(0, this.position.y - 18 * dt);
      }
    }

    // Clamp only in bounded arenas (Endless Cityscape has no boundary walls!)
    if (!isInfiniteArena) {
      const lim = arenaHalfSize - 1.1;
      this.position.x = Math.max(-lim, Math.min(lim, this.position.x));
      this.position.z = Math.max(-lim, Math.min(lim, this.position.z));
    }

    if (!isCleaveHolding) {
      let diff = camYaw - this.facingYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.facingYaw += diff * Math.min(1, dt * 14);
    }

    // Expressive movement lean, banking, torso twist, and heavy recoil
    const targetPitch = (this.dashTimer > 0 ? -0.34 : this.isFlying ? moveInputZ * 0.28 : moveInputZ * 0.16) + this.recoil;
    const targetRoll = -moveInputX * (this.dashTimer > 0 ? 0.24 : this.isFlying ? 0.22 : 0.14);
    const damp = 1 - Math.exp(-12 * dt);
    this.leanPitch = THREE.MathUtils.lerp(this.leanPitch, targetPitch, damp);
    this.leanRoll = THREE.MathUtils.lerp(this.leanRoll, targetRoll, damp);
    this.torsoTwist = THREE.MathUtils.lerp(this.torsoTwist, 0, damp);
    this.recoil = Math.max(0, this.recoil - dt * 2.2);

    const bounceY = this.isFlying
      ? Math.sin(this.hoverTime * 2.8) * 0.14
      : moveMag > 0.05
        ? Math.abs(Math.sin(this.walkPhase)) * 0.09
        : 0;
    this.group.position.set(this.position.x, this.position.y + bounceY, this.position.z);
    this.group.rotation.y = this.facingYaw;

    this.torso.rotation.x = this.leanPitch;
    this.torso.rotation.z = this.leanRoll;
    this.torso.rotation.y = this.torsoTwist;

    const swing = this.isFlying ? 0.18 : Math.sin(this.walkPhase) * 0.62 * Math.min(1, moveMag);
    this.leftLeg.rotation.x = this.isFlying ? 0.22 : swing;
    this.rightLeg.rotation.x = this.isFlying ? -0.14 : -swing;
    // Articulated knee flexion on stride / aerial hover
    this.rig.leftKnee.rotation.x = this.isFlying ? 0.36 : Math.max(0, -swing) * 0.85;
    this.rig.rightKnee.rotation.x = this.isFlying ? 0.22 : Math.max(0, swing) * 0.85;
    // Subtle cloth coat hem sway
    this.rig.coatHem.rotation.x = Math.min(0.28, moveMag * 0.18 + Math.abs(swing) * 0.14);
    this.infinityMat.uniforms['uTime'].value += dt;

    if (this.activeGlb) {
      this.activeGlb.mixer.update(dt);
      if (this.pose === 'slash_right' || this.pose === 'slash_left' || this.pose === 'world_release') {
        this.activeGlb.playClip('attack');
      } else if (this.pose === 'domain' || this.pose === 'fire_charge' || this.pose === 'world_chant') {
        this.activeGlb.playClip('cast');
      } else if (moveMag > 0.15) {
        this.activeGlb.playClip('run');
      } else {
        this.activeGlb.playClip('idle');
      }
    }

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
      this.rightArm.rotation.set(-1.45, -0.35, 0.5);
      this.rig.rightElbow.rotation.x = -0.35;
      this.leftArm.rotation.set(0.25, 0, -0.2);
      this.rig.leftElbow.rotation.x = -0.55;
    } else if (this.pose === 'slash_left') {
      this.leftArm.rotation.set(-1.45, 0.35, -0.5);
      this.rig.leftElbow.rotation.x = -0.35;
      this.rightArm.rotation.set(0.25, 0, 0.2);
      this.rig.rightElbow.rotation.x = -0.55;
    } else if (this.pose === 'cleave_hold') {
      this.rightArm.rotation.set(-1.55, 0.08, 0.1);
      this.rig.rightElbow.rotation.x = -0.22;
      this.leftArm.rotation.set(-0.6, 0.3, -0.25);
      this.rig.leftElbow.rotation.x = -0.7;
    } else if (this.pose === 'fire_charge') {
      this.leftArm.rotation.set(-1.45, 0.15, 0.2);
      this.rig.leftElbow.rotation.x = -0.18;
      this.rightArm.rotation.set(-1.1, -0.45, -0.3);
      this.rig.rightElbow.rotation.x = -0.95;
    } else if (this.pose === 'domain' || this.pose === 'world_chant') {
      this.rightArm.rotation.set(-1.15, -0.65, 0.1);
      this.rig.rightElbow.rotation.x = -0.85;
      this.leftArm.rotation.set(-1.15, 0.65, -0.1);
      this.rig.leftElbow.rotation.x = -0.85;
    } else {
      this.rightArm.rotation.set(-swing * 0.55, 0, 0.1);
      this.rig.rightElbow.rotation.x = -0.32 - Math.max(0, swing) * 0.35;
      this.leftArm.rotation.set(swing * 0.55, 0, -0.1);
      this.rig.leftElbow.rotation.x = -0.32 - Math.max(0, -swing) * 0.35;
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
      color: SORCERER_PALETTES[this.currentSorcerer].accent,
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
    this.shieldTimer = 0;
    this.isFlying = false;
    this.hoverTime = 0;
    this.simpleDomainActive = false;
    this.simpleDomainRemaining = 0;
    this.simpleDomainCooldown = 0;
    this.simpleDomainCounterCds.clear();
    this.infinitySphere.visible = false;
    this.flightHalo.visible = false;
    this.leanPitch = 0;
    this.leanRoll = 0;
    this.torsoTwist = 0;
    this.recoil = 0;
    this.pose = 'idle';
    this.poseTimer = 0;
    this.group.position.copy(this.position);
    for (const a of this.afterimages) this.scene.remove(a.mesh);
    this.afterimages.length = 0;
  }
}
