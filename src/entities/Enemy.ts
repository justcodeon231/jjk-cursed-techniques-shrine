import * as THREE from 'three';
import type { CombatTarget, DamageResult, DamageSource } from '../techniques/CursedTechnique';

export type EnemyKind =
  | 'grunt'
  | 'armored'
  | 'agile'
  | 'finger_bearer'
  | 'speedster'
  | 'boss'
  | 'volcano_boss'
  | 'soul_boss'
  | 'forest_boss'
  | 'dummy'
  | 'armored_dummy';

export interface EnemySpecialEvent {
  type: 'projectile' | 'hazard_pool' | 'summon_adds' | 'enemy_domain';
  ownerId: string;
  origin: THREE.Vector3;
  direction?: THREE.Vector3;
  damage: number;
  colorHex: number;
  titleJp?: string;
  titleEn?: string;
}

interface EnemyStats {
  name: string;
  maxHp: number;
  armor: number;
  radius: number;
  height: number;
  speed: number;
  attackRange: number;
  attackDamage: number;
  attackCooldown: number;
  bodyColor: number;
  accentColor: number;
}

export const ENEMY_CONFIGS: Record<EnemyKind, EnemyStats> = {
  grunt: {
    name: 'Lesser Curse',
    maxHp: 95,
    armor: 0.0,
    radius: 0.68,
    height: 2.0,
    speed: 4.1,
    attackRange: 1.9,
    attackDamage: 10,
    attackCooldown: 1.25,
    bodyColor: 0x2a1f24,
    accentColor: 0xdc143c,
  },
  armored: {
    name: 'Armored Special-Grade',
    maxHp: 280,
    armor: 0.72,
    radius: 1.05,
    height: 3.05,
    speed: 2.45,
    attackRange: 2.8,
    attackDamage: 20,
    attackCooldown: 2.0,
    bodyColor: 0x1c202c,
    accentColor: 0xdfb15b,
  },
  agile: {
    name: 'Shadow Stalker',
    maxHp: 130,
    armor: 0.15,
    radius: 0.64,
    height: 1.95,
    speed: 6.2,
    attackRange: 2.1,
    attackDamage: 12,
    attackCooldown: 1.0,
    bodyColor: 0x171b24,
    accentColor: 0xff4f6d,
  },
  finger_bearer: {
    name: 'Finger Bearer',
    maxHp: 260,
    armor: 0.25,
    radius: 0.88,
    height: 2.65,
    speed: 3.8,
    attackRange: 2.5,
    attackDamage: 16,
    attackCooldown: 1.5,
    bodyColor: 0xd8cfc4,
    accentColor: 0xff5a1f,
  },
  speedster: {
    name: 'Heavenly Assassin',
    maxHp: 220,
    armor: 0.1,
    radius: 0.65,
    height: 2.05,
    speed: 8.6,
    attackRange: 2.4,
    attackDamage: 16,
    attackCooldown: 0.85,
    bodyColor: 0x141720,
    accentColor: 0xe2e8f0,
  },
  boss: {
    name: 'Adapting General',
    maxHp: 920,
    armor: 0.45,
    radius: 1.32,
    height: 4.1,
    speed: 3.4,
    attackRange: 3.5,
    attackDamage: 26,
    attackCooldown: 1.85,
    bodyColor: 0xd9d4cb,
    accentColor: 0xdfb15b,
  },
  volcano_boss: {
    name: 'Volcanic Disaster',
    maxHp: 980,
    armor: 0.36,
    radius: 1.25,
    height: 3.55,
    speed: 4.1,
    attackRange: 3.2,
    attackDamage: 24,
    attackCooldown: 1.7,
    bodyColor: 0x3b231e,
    accentColor: 0xff5a1f,
  },
  soul_boss: {
    name: 'Soul Transfigurer',
    maxHp: 880,
    armor: 0.28,
    radius: 1.1,
    height: 3.3,
    speed: 4.8,
    attackRange: 3.4,
    attackDamage: 22,
    attackCooldown: 1.45,
    bodyColor: 0xcbd5e1,
    accentColor: 0x818cf8,
  },
  forest_boss: {
    name: 'Calamity Forest',
    maxHp: 1120,
    armor: 0.55,
    radius: 1.38,
    height: 4.2,
    speed: 2.9,
    attackRange: 3.6,
    attackDamage: 28,
    attackCooldown: 1.95,
    bodyColor: 0xe2ded5,
    accentColor: 0x22c55e,
  },
  dummy: {
    name: 'Training Dummy',
    maxHp: 120,
    armor: 0.0,
    radius: 0.68,
    height: 2.25,
    speed: 0,
    attackRange: 0,
    attackDamage: 0,
    attackCooldown: 999,
    bodyColor: 0x3b3532,
    accentColor: 0xf2ede4,
  },
  armored_dummy: {
    name: 'Armored Dummy',
    maxHp: 280,
    armor: 0.72,
    radius: 0.92,
    height: 2.6,
    speed: 0,
    attackRange: 0,
    attackDamage: 0,
    attackCooldown: 999,
    bodyColor: 0x202430,
    accentColor: 0xdfb15b,
  },
};

export class Enemy implements CombatTarget {
  public readonly id: string;
  public readonly kind: EnemyKind;
  public readonly name: string;
  public readonly position: THREE.Vector3;
  public readonly radius: number;
  public readonly height: number;
  public readonly maxHp: number;
  public hp: number;
  public readonly armor: number;
  public readonly isDummy: boolean;
  public readonly isBoss: boolean;
  public isAlive = true;

  public readonly group = new THREE.Group();
  public readonly labelEl: HTMLElement | null;
  private readonly labelFillEl: HTMLElement | null;
  private readonly adaptLabelEl: HTMLElement | null;

  private readonly stats: EnemyStats;
  private readonly bodyMat: THREE.MeshStandardMaterial;
  private readonly telegraphRing: THREE.Mesh | null = null;
  private readonly adaptWheel: THREE.Group | null = null;
  private readonly limbs: THREE.Object3D[] = [];
  private adaptWheelTargetRot = 0;

  private readonly adaptation = new Map<DamageSource, number>();

  // Physics ragdoll, knockback, stagger, stun & vulnerability states
  private readonly knockbackVel = new THREE.Vector3();
  private readonly ragdollSpin = new THREE.Vector3();
  public ragdollDeathTimer = 0;
  private staggerTilt = 0;
  private stunTimer = 0;
  private vulnMult = 1;
  private vulnTimer = 0;

  private pinned = false;
  private flashTimer = 0;
  private attackTimer = 0;
  private telegraphTimer = 0;
  private specialCooldown = 3.2;
  private domainCooldown = 8.5;
  private strafeSign = Math.random() > 0.5 ? 1 : -1;
  private bobPhase = Math.random() * Math.PI * 2;
  private respawnTimer = 0;
  private readonly spawnOrigin: THREE.Vector3;

  constructor(
    id: string,
    kind: EnemyKind,
    spawnPos: THREE.Vector3,
    labelsContainer: HTMLElement | null,
    hpScale = 1,
  ) {
    this.id = id;
    this.kind = kind;
    this.stats = ENEMY_CONFIGS[kind];
    this.name = this.stats.name;
    this.maxHp = Math.round(this.stats.maxHp * hpScale);
    this.hp = this.maxHp;
    this.armor = this.stats.armor;
    this.radius = this.stats.radius;
    this.height = this.stats.height;
    this.isDummy = kind === 'dummy' || kind === 'armored_dummy';
    this.isBoss =
      kind === 'boss' || kind === 'volcano_boss' || kind === 'soul_boss' || kind === 'forest_boss';
    this.position = spawnPos.clone();
    this.spawnOrigin = spawnPos.clone();
    this.group.position.copy(this.position);

    this.bodyMat = new THREE.MeshStandardMaterial({
      color: this.stats.bodyColor,
      roughness: this.armor > 0.4 ? 0.34 : 0.72,
      metalness: this.armor > 0.4 ? 0.52 : 0.15,
    });
    const accentMat = new THREE.MeshBasicMaterial({ color: this.stats.accentColor });
    const silverMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.85,
      roughness: 0.22,
    });

    const addBossRing = (color: number) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.6, this.stats.attackRange, 36),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.48,
          side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      ring.visible = false;
      return ring;
    };

    if (kind === 'boss') {
      // Sculpted Adapting General (Mahoraga): athletic Lathe torso, winged fins, tapered muscular arms, Sword of Extermination, Golden Dharma Wheel
      const torsoPts = [
        new THREE.Vector2(0.52, 0.0),
        new THREE.Vector2(0.62, 0.65),
        new THREE.Vector2(0.86, 1.45),
        new THREE.Vector2(0.76, 1.95),
        new THREE.Vector2(0.32, 2.2),
      ];
      const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), this.bodyMat);
      torso.scale.set(1.12, 1, 0.72);
      torso.position.y = 1.15;
      torso.castShadow = true;
      const sash = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.92, 1.15, 16),
        new THREE.MeshStandardMaterial({ color: 0x13121a, roughness: 0.78 }),
      );
      sash.position.y = 0.62;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 14), this.bodyMat);
      head.scale.set(0.88, 1.12, 1.05);
      head.position.y = 3.48;
      const finL = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.95, 8), this.bodyMat);
      finL.position.set(-0.68, 3.58, 0.05);
      finL.rotation.z = 1.15;
      const finR = finL.clone();
      finR.position.x = 0.68;
      finR.rotation.z = -1.15;
      const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 1.35, 6, 12), this.bodyMat);
      armL.position.set(-1.12, 2.0, 0);
      const armR = new THREE.Group();
      armR.position.set(1.12, 2.4, 0);
      const armRMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 1.35, 6, 12), this.bodyMat);
      armRMesh.position.y = -0.4;
      const sword = new THREE.Mesh(new THREE.ConeGeometry(0.16, 2.25, 6), silverMat);
      sword.scale.set(0.55, 1, 1.4);
      sword.position.set(0.2, -1.1, 0.55);
      sword.rotation.x = Math.PI * 0.68;
      armR.add(armRMesh, sword);
      this.limbs.push(armL, armR);

      const wheel = new THREE.Group();
      wheel.position.set(0, 4.45, -0.3);
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xdfb15b,
        emissive: 0x6e4a0c,
        emissiveIntensity: 0.55,
        metalness: 0.86,
        roughness: 0.2,
      });
      wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.08, 10, 28), goldMat));
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.05, 8), goldMat);
        spoke.rotation.z = angle;
        wheel.add(spoke);
      }
      this.adaptWheel = wheel;

      this.telegraphRing = addBossRing(0xdfb15b);
      this.group.add(torso, sash, head, finL, finR, armL, armR, wheel, this.telegraphRing);
    } else if (kind === 'volcano_boss') {
      // Sculpted Volcanic Disaster Boss (Jogo): draped ember mantle, organic volcano crater head, glowing HDR magma core, cyclops eye
      const cloakMat = new THREE.MeshStandardMaterial({ color: 0x221410, roughness: 0.82, metalness: 0.08 });
      const lavaMat = new THREE.MeshStandardMaterial({
        color: 0xff5a1f,
        emissive: 0xff4500,
        emissiveIntensity: 2.2,
        roughness: 0.3,
      });
      const cloakPts = [
        new THREE.Vector2(1.18, 0.0),
        new THREE.Vector2(0.96, 0.9),
        new THREE.Vector2(0.84, 1.8),
        new THREE.Vector2(0.55, 2.38),
      ];
      const body = new THREE.Mesh(new THREE.LatheGeometry(cloakPts, 18), cloakMat);
      body.castShadow = true;
      const craterPts = [
        new THREE.Vector2(0.42, 0.0),
        new THREE.Vector2(0.76, 0.25),
        new THREE.Vector2(0.68, 0.72),
        new THREE.Vector2(0.46, 1.12),
      ];
      const craterHead = new THREE.Mesh(new THREE.LatheGeometry(craterPts, 16), this.bodyMat);
      craterHead.position.y = 2.35;
      const lavaTop = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), lavaMat);
      lavaTop.scale.set(1, 0.45, 1);
      lavaTop.position.y = 3.44;
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 14, 14),
        new THREE.MeshStandardMaterial({ color: 0xfff3b0, emissive: 0xffcc66, emissiveIntensity: 1.4 }),
      );
      eye.position.set(0, 2.75, 0.62);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 10), new THREE.MeshBasicMaterial({ color: 0x0b0b0e }));
      pupil.position.set(0, 2.75, 0.82);
      const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 1.05, 6, 12), this.bodyMat);
      armL.position.set(-0.92, 1.85, 0);
      const armR = armL.clone();
      armR.position.x = 0.92;
      this.limbs.push(armL, armR);
      this.telegraphRing = addBossRing(0xff5a1f);
      this.group.add(body, craterHead, lavaTop, eye, pupil, armL, armR, this.telegraphRing);
    } else if (kind === 'soul_boss') {
      // Sculpted Soul Transfiguration Boss (Mahito): sleek anatomical cloak, stitched pale cranium, sculpted shifting blade arms
      const hairMat = new THREE.MeshStandardMaterial({ color: 0x5c6d84, roughness: 0.55 });
      const stitchMat = new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.6 });
      const torso = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.48, 1.1, 8, 14),
        new THREE.MeshStandardMaterial({ color: 0x1a1e2b, roughness: 0.72 }),
      );
      torso.position.y = 1.65;
      torso.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 14), this.bodyMat);
      head.scale.set(0.9, 1.08, 0.95);
      head.position.y = 2.86;
      const stitch = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.025, 8, 20), stitchMat);
      stitch.rotation.x = Math.PI / 2;
      stitch.position.set(0, 2.84, 0);
      const hair = new THREE.Mesh(new THREE.ConeGeometry(0.44, 1.1, 10), hairMat);
      hair.position.set(-0.18, 3.02, -0.18);
      hair.rotation.z = 0.35;
      const bladeL = new THREE.Mesh(new THREE.ConeGeometry(0.22, 2.15, 8), silverMat);
      bladeL.position.set(-0.86, 1.75, 0.35);
      bladeL.rotation.x = Math.PI * 0.42;
      const bladeR = bladeL.clone();
      bladeR.position.x = 0.86;
      this.limbs.push(bladeL, bladeR);
      this.telegraphRing = addBossRing(0x818cf8);
      this.group.add(torso, head, stitch, hair, bladeL, bladeR, this.telegraphRing);
    } else if (kind === 'forest_boss') {
      // Sculpted Calamity Forest Boss (Hanami): muscular curved torso, organic bark antlers, glowing emerald flower bud
      const barkMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.88 });
      const flowerMat = new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x16a34a,
        emissiveIntensity: 1.5,
        roughness: 0.4,
      });
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.78, 1.25, 8, 16), this.bodyMat);
      torso.scale.set(1.12, 1, 0.82);
      torso.position.y = 2.05;
      torso.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 14, 14), this.bodyMat);
      head.position.y = 3.55;
      const antlerL = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.45, 8), barkMat);
      antlerL.position.set(-0.55, 4.15, 0.2);
      antlerL.rotation.z = 0.55;
      const antlerR = antlerL.clone();
      antlerR.position.x = 0.55;
      antlerR.rotation.z = -0.55;
      const bud = new THREE.Mesh(new THREE.SphereGeometry(0.48, 14, 14), flowerMat);
      bud.position.set(-1.05, 2.85, 0.15);
      const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 1.35, 6, 12), barkMat);
      armL.position.set(-1.16, 1.9, 0);
      const armR = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 1.35, 6, 12), this.bodyMat);
      armR.position.set(1.16, 1.9, 0);
      this.limbs.push(armL, armR);
      this.telegraphRing = addBossRing(0x22c55e);
      this.group.add(torso, head, antlerL, antlerR, bud, armL, armR, this.telegraphRing);
    } else if (kind === 'finger_bearer') {
      // Special-Grade Finger Bearer: sculpted muscular torso + HDR glowing crimson-amber cursed core
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.54, 1.25, 8, 14), this.bodyMat);
      torso.position.y = 1.45;
      torso.castShadow = true;
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 1),
        new THREE.MeshStandardMaterial({ color: 0xff6a1a, emissive: 0xff3b00, emissiveIntensity: 2.0 }),
      );
      core.position.set(0, 1.65, 0.48);
      const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.92, 6, 10), this.bodyMat);
      armL.position.set(-0.75, 1.5, 0);
      const armR = armL.clone();
      armR.position.x = 0.75;
      this.limbs.push(armL, armR);
      this.group.add(torso, core, armL, armR);
    } else if (kind === 'speedster') {
      // Heavenly Restriction Assassin (Toji-style): sleek sculpted athletic silhouette + metallic silver Inverted Spear
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.76, 6, 12), this.bodyMat);
      torso.scale.set(1.1, 1, 0.78);
      torso.position.y = 1.3;
      torso.castShadow = true;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.21, 14, 12),
        new THREE.MeshStandardMaterial({ color: 0xdfb9a0, roughness: 0.58 }),
      );
      head.position.y = 2.02;
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.35, 6), silverMat);
      blade.scale.set(0.45, 1, 1.3);
      blade.position.set(0.52, 1.25, 0.45);
      blade.rotation.x = Math.PI * 0.62;
      const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.68, 6, 10), this.bodyMat);
      armL.position.set(-0.44, 1.35, 0);
      this.limbs.push(armL, blade);
      this.group.add(torso, head, blade, armL);
    } else if (kind === 'armored' || kind === 'armored_dummy') {
      const torso = new THREE.Mesh(
        new THREE.CapsuleGeometry(this.radius * 0.66, this.height * 0.36, 8, 14),
        this.bodyMat,
      );
      torso.position.y = this.height * 0.52;
      torso.castShadow = true;
      const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 1.0, 6, 10), this.bodyMat);
      armL.position.set(-this.radius * 0.92, this.height * 0.48, 0);
      const armR = armL.clone();
      armR.position.x = this.radius * 0.92;
      this.limbs.push(armL, armR);
      const plateTrim = new THREE.Mesh(
        new THREE.TorusGeometry(this.radius * 0.68, 0.06, 8, 20),
        accentMat,
      );
      plateTrim.rotation.x = Math.PI / 2;
      plateTrim.position.y = this.height * 0.62;
      const helm = new THREE.Mesh(new THREE.OctahedronGeometry(0.44, 1), this.bodyMat);
      helm.position.y = this.height * 0.92;
      const eye = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.32, 4, 8), accentMat);
      eye.rotation.z = Math.PI / 2;
      eye.position.set(0, this.height * 0.92, 0.36);
      this.group.add(torso, armL, armR, plateTrim, helm, eye);

      if (!this.isDummy) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.5, this.stats.attackRange, 32),
          new THREE.MeshBasicMaterial({
            color: 0xff2647,
            transparent: true,
            opacity: 0.42,
            side: THREE.DoubleSide,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.05;
        ring.visible = false;
        this.group.add(ring);
        this.telegraphRing = ring;
      }
    } else if (kind === 'agile') {
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.8, 12), this.bodyMat);
      body.position.y = 0.95;
      body.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 12), this.bodyMat);
      head.position.set(0, 1.7, 0.14);
      const visor = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.28, 4, 8), accentMat);
      visor.rotation.z = Math.PI / 2;
      visor.position.set(0, 1.72, 0.36);
      const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.72, 6, 10), this.bodyMat);
      armL.position.set(-0.46, 1.1, 0);
      const armR = armL.clone();
      armR.position.x = 0.46;
      this.limbs.push(armL, armR);
      this.group.add(body, head, visor, armL, armR);
    } else if (kind === 'dummy') {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 2.0, 12), this.bodyMat);
      post.position.y = 1.0;
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.72, 8, 14), this.bodyMat);
      torso.position.y = 1.45;
      torso.castShadow = true;
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.045, 8, 18), accentMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 1.45;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 14), this.bodyMat);
      head.position.y = 2.2;
      this.group.add(post, torso, band, head);
    } else {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 0.85, 8, 14), this.bodyMat);
      body.position.y = 0.95;
      body.castShadow = true;
      const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.66, 6, 10), this.bodyMat);
      armL.position.set(-0.5, 1.05, 0);
      const armR = armL.clone();
      armR.position.x = 0.5;
      this.limbs.push(armL, armR);
      const eyes = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.3, 4, 8), accentMat);
      eyes.rotation.z = Math.PI / 2;
      eyes.position.set(0, 1.45, 0.34);
      this.group.add(body, armL, armR, eyes);
    }

    if (labelsContainer) {
      const el = document.createElement('div');
      el.className = `enemy-tag${this.isBoss ? ' boss' : this.armor >= 0.4 ? ' armored' : ''}`;
      const badge = this.isBoss
        ? `<span class="enemy-tag-armor">SPECIAL-GRADE BOSS</span>`
        : this.armor >= 0.4
          ? `<span class="enemy-tag-armor">ARMOR ${Math.round(this.armor * 100)}%</span>`
          : '';
      el.innerHTML = `<div class="enemy-tag-name">${this.name}${badge}</div><div class="enemy-tag-bar"><div class="enemy-tag-fill" style="width:100%"></div></div>${this.isBoss ? '<div class="enemy-tag-adapt"></div>' : ''}`;
      labelsContainer.appendChild(el);
      this.labelEl = el;
      this.labelFillEl = el.querySelector('.enemy-tag-fill');
      this.adaptLabelEl = el.querySelector('.enemy-tag-adapt');
    } else {
      this.labelEl = null;
      this.labelFillEl = null;
      this.adaptLabelEl = null;
    }
  }

  public getAdaptation(source: DamageSource): number {
    return this.adaptation.get(source) ?? 0;
  }

  public isStunned(): boolean {
    return this.stunTimer > 0;
  }

  public applyPull(center: THREE.Vector3, strength: number, dt: number): void {
    if (!this.isAlive || this.isDummy) return;
    const toCenter = new THREE.Vector3(center.x - this.position.x, 0, center.z - this.position.z);
    const dist = toCenter.length();
    if (dist > 0.5) {
      toCenter.divideScalar(dist);
      this.position.addScaledVector(toCenter, strength * dt);
      this.staggerTilt = Math.min(0.45, this.staggerTilt + dt * 2.4);
    }
  }

  public applyKnockback(direction: THREE.Vector3, force: number): void {
    if (this.isDummy) {
      this.staggerTilt = 0.55;
      return;
    }
    const dir = direction.clone().setY(0);
    if (dir.lengthSq() < 0.001) dir.set(0, 0, -1);
    dir.normalize();
    const massScale = this.isBoss ? 0.45 : this.armor > 0.5 ? 0.65 : 1.0;
    this.knockbackVel.set(dir.x * force * massScale, Math.min(11, force * 0.42 * massScale), dir.z * force * massScale);
    this.ragdollSpin.set((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 7);
    this.staggerTilt = 0.65;
  }

  public applyStun(durationSec: number): void {
    if (!this.isAlive) return;
    this.stunTimer = Math.max(this.stunTimer, durationSec);
    if (this.telegraphRing) this.telegraphRing.visible = false;
    this.telegraphTimer = 0;
  }

  public setDamageVuln(multiplier: number, durationSec: number): void {
    this.vulnMult = Math.max(this.vulnMult, multiplier);
    this.vulnTimer = Math.max(this.vulnTimer, durationSec);
  }

  public isTelegraphingNear(playerPos: THREE.Vector3): boolean {
    if (!this.isAlive || this.isDummy || this.stunTimer > 0) return false;
    const dist = Math.hypot(playerPos.x - this.position.x, playerPos.z - this.position.z);
    if (this.telegraphTimer > 0 && this.telegraphTimer < 0.32 && dist <= this.stats.attackRange + 1.2) {
      return true;
    }
    return dist <= this.stats.attackRange + 0.8 && this.attackTimer <= 0.25;
  }

  public setPinned(pinned: boolean): void {
    this.pinned = pinned;
    if (pinned && this.telegraphRing) {
      this.telegraphRing.visible = false;
      this.telegraphTimer = 0;
    }
  }

  public takeDamage(rawAmount: number, source: DamageSource): DamageResult {
    if (!this.isAlive) return { dealt: 0, killed: false, resisted: false };

    // Heavenly Restriction Assassin (Toji-style): sidesteps 55% of basic ranged primary hits
    if (this.kind === 'speedster' && source === 'dismantle' && !this.pinned && this.stunTimer <= 0) {
      if (Math.random() < 0.55) {
        const side = Math.random() > 0.5 ? 1 : -1;
        this.position.x += Math.cos(this.group.rotation.y) * side * 2.2;
        this.position.z -= Math.sin(this.group.rotation.y) * side * 2.2;
        this.flashTimer = 0.08;
        return { dealt: 0, killed: false, resisted: true };
      }
    }

    let dealt = Math.round(rawAmount * (this.vulnTimer > 0 ? this.vulnMult : 1));
    let resisted = false;
    let adapted = false;
    let adaptationPct = 0;

    if (source !== 'world_slash') {
      if (source === 'dismantle' && this.armor > 0) {
        dealt = Math.max(1, Math.round(dealt * (1 - this.armor)));
        resisted = this.armor >= 0.4;
      }

      if (this.kind === 'boss') {
        const currentAdapt = this.adaptation.get(source) ?? 0;
        if (currentAdapt > 0) {
          dealt = Math.max(1, Math.round(dealt * (1 - currentAdapt)));
          adapted = true;
          adaptationPct = Math.round(currentAdapt * 100);
        }
        const step = source === 'dismantle' ? 0.15 : 0.25;
        const nextAdapt = Math.min(0.75, currentAdapt + step);
        if (nextAdapt > currentAdapt) {
          this.adaptation.set(source, nextAdapt);
          this.adaptWheelTargetRot += Math.PI / 4;
          if (this.adaptLabelEl) {
            this.adaptLabelEl.textContent = `ADAPTED ${source.replace('_', ' ').toUpperCase()} ${Math.round(nextAdapt * 100)}%`;
          }
        }
      }
    }

    this.hp = Math.max(0, this.hp - dealt);
    this.flashTimer = source === 'cleave' || source === 'world_slash' ? 0.18 : 0.11;
    this.staggerTilt = Math.min(0.55, this.staggerTilt + 0.26);

    if (this.labelFillEl) {
      this.labelFillEl.style.width = `${Math.round((this.hp / this.maxHp) * 100)}%`;
    }

    if (this.hp <= 0) {
      this.isAlive = false;
      this.pinned = false;
      if (this.labelEl) this.labelEl.style.display = 'none';
      if (this.isDummy) {
        this.group.visible = false;
        this.respawnTimer = 2.8;
      } else {
        // Trigger physics ragdoll death tumble for 1.25s before despawning!
        this.ragdollDeathTimer = 1.25;
        if (this.knockbackVel.lengthSq() < 12) {
          const angle = Math.random() * Math.PI * 2;
          this.knockbackVel.set(Math.cos(angle) * 8.5, 5.5, Math.sin(angle) * 8.5);
        }
        this.ragdollSpin.set(
          (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 12,
        );
      }
      return { dealt, killed: true, resisted, adapted, adaptationPct };
    }
    return { dealt, killed: false, resisted, adapted, adaptationPct };
  }

  public isReadyToRemove(): boolean {
    return !this.isAlive && !this.isDummy && this.ragdollDeathTimer <= 0;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    arenaHalfSize: number,
    onAttackPlayer: (dmg: number) => void,
    isInfiniteArena = false,
    onSpecialEvent?: (ev: EnemySpecialEvent) => void,
  ): void {
    // Ragdoll death tumble physics
    if (!this.isAlive) {
      if (this.isDummy && this.respawnTimer > 0) {
        this.respawnTimer -= dt;
        if (this.respawnTimer <= 0) {
          this.hp = this.maxHp;
          this.isAlive = true;
          this.position.copy(this.spawnOrigin);
          this.group.position.copy(this.position);
          this.group.rotation.set(0, 0, 0);
          this.group.visible = true;
          if (this.labelEl) this.labelEl.style.display = 'flex';
          if (this.labelFillEl) this.labelFillEl.style.width = '100%';
        }
      } else if (this.ragdollDeathTimer > 0) {
        this.ragdollDeathTimer -= dt;
        this.knockbackVel.y -= 24 * dt;
        this.position.addScaledVector(this.knockbackVel, dt);
        if (this.position.y < 0.3) {
          this.position.y = 0.3;
          this.knockbackVel.y *= -0.35;
          this.knockbackVel.x *= 0.72;
          this.knockbackVel.z *= 0.72;
        }
        this.group.position.copy(this.position);
        this.group.rotation.x += this.ragdollSpin.x * dt;
        this.group.rotation.y += this.ragdollSpin.y * dt;
        this.group.rotation.z += this.ragdollSpin.z * dt;
        const scale = Math.max(0.05, Math.min(1, this.ragdollDeathTimer / 0.35));
        this.group.scale.setScalar(scale);
      }
      return;
    }

    this.bobPhase += dt * (this.pinned ? 18 : 6.2);
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    this.vulnTimer = Math.max(0, this.vulnTimer - dt);
    if (this.vulnTimer <= 0) this.vulnMult = 1;
    this.staggerTilt = Math.max(0, this.staggerTilt - dt * 2.6);

    // Live knockback physics (from Gojo Red, Divergent Fist, Fire Arrow, etc.)
    if (this.knockbackVel.lengthSq() > 0.25) {
      this.knockbackVel.y -= 24 * dt;
      this.position.addScaledVector(this.knockbackVel, dt);
      if (this.position.y <= 0) {
        this.position.y = 0;
        this.knockbackVel.y = 0;
        this.knockbackVel.x *= Math.max(0, 1 - dt * 8);
        this.knockbackVel.z *= Math.max(0, 1 - dt * 8);
      }
      this.group.rotation.x = THREE.MathUtils.lerp(this.group.rotation.x, -this.staggerTilt, 0.25);
    } else {
      this.position.y = 0;
      this.group.rotation.x = THREE.MathUtils.lerp(this.group.rotation.x, -this.staggerTilt * 0.7, 0.2);
      this.group.rotation.z = THREE.MathUtils.lerp(this.group.rotation.z, 0, 0.2);
    }

    // Animated limbs
    if (!this.isDummy && this.stunTimer <= 0 && !this.pinned) {
      const swing = Math.sin(this.bobPhase) * 0.55;
      if (this.limbs[0]) this.limbs[0].rotation.x = swing;
      if (this.limbs[1]) this.limbs[1].rotation.x = -swing;
    }

    if (this.adaptWheel) {
      this.adaptWheel.rotation.z = THREE.MathUtils.lerp(
        this.adaptWheel.rotation.z,
        this.adaptWheelTargetRot,
        Math.min(1, dt * 8),
      );
    }

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.bodyMat.emissive.setHex(this.flashTimer > 0 ? 0x8f152a : 0x000000);
    } else if (this.stunTimer > 0) {
      this.bodyMat.emissive.setHex(0x1f4b7a);
    } else if (this.pinned) {
      this.bodyMat.emissive.setHex(0x4a0915);
    } else {
      this.bodyMat.emissive.setHex(0x000000);
    }

    if (!this.isDummy && !this.pinned && this.stunTimer <= 0 && this.knockbackVel.lengthSq() < 2) {
      const toPlayer = new THREE.Vector3(
        playerPos.x - this.position.x,
        0,
        playerPos.z - this.position.z,
      );
      const dist = toPlayer.length();
      if (dist > 0.01) {
        this.group.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
        toPlayer.divideScalar(dist);
      }

      if (this.telegraphTimer > 0) {
        this.telegraphTimer -= dt;
        if (this.telegraphRing) {
          this.telegraphRing.visible = true;
          const pulse = 0.5 + 0.5 * Math.sin(this.telegraphTimer * 28);
          this.telegraphRing.scale.setScalar(0.85 + pulse * 0.15);
        }
        if (this.telegraphTimer <= 0) {
          if (this.telegraphRing) this.telegraphRing.visible = false;
          if (dist <= this.stats.attackRange + 0.55) {
            onAttackPlayer(this.stats.attackDamage);
          }
          this.attackTimer = this.stats.attackCooldown;
        }
      } else {
        this.attackTimer = Math.max(0, this.attackTimer - dt);
        if (dist > this.stats.attackRange * 0.85) {
          this.position.addScaledVector(toPlayer, this.stats.speed * dt);
          if ((this.kind === 'agile' || this.kind === 'speedster') && dist < 14) {
            this.position.x += -toPlayer.z * this.strafeSign * (this.kind === 'speedster' ? 4.8 : 3.1) * dt;
            this.position.z += toPlayer.x * this.strafeSign * (this.kind === 'speedster' ? 4.8 : 3.1) * dt;
          }
        } else if (this.attackTimer <= 0) {
          if (this.kind === 'armored' || this.isBoss) {
            this.telegraphTimer = this.isBoss ? 0.56 : 0.68;
          } else {
            onAttackPlayer(this.stats.attackDamage);
            this.attackTimer = this.stats.attackCooldown;
          }
        }

        // Signature Special Abilities & Boss Domain Expansions
        if (onSpecialEvent) {
          this.specialCooldown = Math.max(0, this.specialCooldown - dt);
          this.domainCooldown = Math.max(0, this.domainCooldown - dt);

          if (this.kind === 'finger_bearer' && this.specialCooldown <= 0 && dist > 5.5 && dist < 24) {
            this.specialCooldown = 2.9;
            onSpecialEvent({
              type: 'projectile',
              ownerId: this.id,
              origin: this.position.clone().add(new THREE.Vector3(0, 1.65, 0)),
              direction: toPlayer.clone(),
              damage: 14,
              colorHex: 0xff5a1f,
            });
          } else if (this.kind === 'volcano_boss') {
            if (this.domainCooldown <= 0 && this.hp <= this.maxHp * 0.82) {
              this.domainCooldown = 26;
              onSpecialEvent({
                type: 'enemy_domain',
                ownerId: this.id,
                origin: this.position.clone(),
                damage: 8,
                colorHex: 0xff4500,
                titleJp: '領域展開 ・ 蓋棺鉄囲山',
                titleEn: 'ENEMY DOMAIN: COFFIN OF THE IRON MOUNTAIN',
              });
            } else if (this.specialCooldown <= 0 && dist < 24) {
              this.specialCooldown = 3.8;
              onSpecialEvent({
                type: Math.random() < 0.55 ? 'hazard_pool' : 'projectile',
                ownerId: this.id,
                origin: playerPos.clone().setY(0),
                direction: toPlayer.clone(),
                damage: 16,
                colorHex: 0xff5a1f,
              });
            }
          } else if (this.kind === 'soul_boss') {
            if (this.domainCooldown <= 0 && this.hp <= this.maxHp * 0.82) {
              this.domainCooldown = 26;
              onSpecialEvent({
                type: 'enemy_domain',
                ownerId: this.id,
                origin: this.position.clone(),
                damage: 8,
                colorHex: 0x818cf8,
                titleJp: '領域展開 ・ 自閉円頓裹',
                titleEn: 'ENEMY DOMAIN: SELF-EMBODIMENT OF PERFECTION',
              });
            } else if (this.specialCooldown <= 0) {
              this.specialCooldown = 6.5;
              onSpecialEvent({
                type: 'summon_adds',
                ownerId: this.id,
                origin: this.position.clone(),
                damage: 0,
                colorHex: 0x818cf8,
              });
            }
          } else if (this.kind === 'forest_boss' && this.specialCooldown <= 0 && dist < 24) {
            this.specialCooldown = 4.0;
            onSpecialEvent({
              type: Math.random() < 0.5 ? 'hazard_pool' : 'projectile',
              ownerId: this.id,
              origin: Math.random() < 0.5 ? playerPos.clone().setY(0) : this.position.clone().add(new THREE.Vector3(0, 2.4, 0)),
              direction: toPlayer.clone(),
              damage: 18,
              colorHex: 0x22c55e,
            });
          }
        }
      }

      if (!isInfiniteArena) {
        const lim = arenaHalfSize - 1.5;
        this.position.x = Math.max(-lim, Math.min(lim, this.position.x));
        this.position.z = Math.max(-lim, Math.min(lim, this.position.z));
      }
    }

    this.group.position.set(
      this.position.x + (this.pinned ? (Math.random() - 0.5) * 0.09 : 0),
      this.position.y + (this.position.y === 0 ? Math.sin(this.bobPhase) * (this.isDummy ? 0 : 0.04) : 0),
      this.position.z + (this.pinned ? (Math.random() - 0.5) * 0.09 : 0),
    );
  }

  public projectLabel(camera: THREE.PerspectiveCamera, width: number, height: number): void {
    if (!this.labelEl || !this.isAlive) return;
    const p = new THREE.Vector3(
      this.position.x,
      this.position.y + this.height + (this.isBoss ? 1.15 : 0.55),
      this.position.z,
    );
    const dist = p.distanceTo(camera.position);
    p.project(camera);
    if (p.z >= 1 || p.z <= -1 || dist > 44) {
      this.labelEl.style.opacity = '0';
      return;
    }
    const x = (p.x * 0.5 + 0.5) * width;
    const y = (-p.y * 0.5 + 0.5) * height;
    this.labelEl.style.opacity = '1';
    this.labelEl.style.left = `${x.toFixed(1)}px`;
    this.labelEl.style.top = `${y.toFixed(1)}px`;
  }

  public dispose(): void {
    this.labelEl?.remove();
    this.bodyMat.dispose();
  }
}
