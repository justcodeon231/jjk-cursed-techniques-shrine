import * as THREE from 'three';
import type { CombatTarget, DamageResult, DamageSource } from '../techniques/CursedTechnique';

export type EnemyKind = 'grunt' | 'armored' | 'agile' | 'boss' | 'dummy' | 'armored_dummy';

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
  private adaptWheelTargetRot = 0;

  /** Per-DamageSource adaptation resistance (0..0.75) for Adapting Boss */
  private readonly adaptation = new Map<DamageSource, number>();

  private pinned = false;
  private flashTimer = 0;
  private attackTimer = 0;
  private telegraphTimer = 0;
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
    this.isBoss = kind === 'boss';
    this.position = spawnPos.clone();
    this.spawnOrigin = spawnPos.clone();
    this.group.position.copy(this.position);

    this.bodyMat = new THREE.MeshStandardMaterial({
      color: this.stats.bodyColor,
      roughness: this.armor > 0.4 ? 0.34 : 0.72,
      metalness: this.armor > 0.4 ? 0.52 : 0.15,
    });
    const accentMat = new THREE.MeshBasicMaterial({ color: this.stats.accentColor });

    if (kind === 'boss') {
      // Towering Mahoraga-inspired Adapting General + rotating 8-spoked Golden Wheel
      const torso = new THREE.Mesh(new THREE.BoxGeometry(1.65, 2.1, 1.15), this.bodyMat);
      torso.position.y = 2.05;
      torso.castShadow = true;
      const sash = new THREE.Mesh(
        new THREE.BoxGeometry(1.75, 0.9, 1.2),
        new THREE.MeshStandardMaterial({ color: 0x15141c, roughness: 0.8 }),
      );
      sash.position.y = 0.75;
      const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), this.bodyMat);
      head.position.y = 3.45;
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 0.15), this.bodyMat);
      wingL.position.set(-0.75, 3.5, 0.1);
      wingL.rotation.z = 0.45;
      const wingR = wingL.clone();
      wingR.position.x = 0.75;
      wingR.rotation.z = -0.45;

      // Rotating Golden 8-Spoke Adaptation Wheel
      const wheel = new THREE.Group();
      wheel.position.set(0, 4.45, -0.3);
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xdfb15b,
        emissive: 0x5c3e0a,
        metalness: 0.75,
        roughness: 0.25,
      });
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.08, 8, 24), goldMat);
      wheel.add(rim);
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.05, 6), goldMat);
        spoke.rotation.z = angle;
        wheel.add(spoke);
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), goldMat);
        orb.position.set(Math.cos(angle) * 1.05, Math.sin(angle) * 1.05, 0);
        wheel.add(orb);
      }
      this.adaptWheel = wheel;

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.6, this.stats.attackRange, 36),
        new THREE.MeshBasicMaterial({
          color: 0xdfb15b,
          transparent: true,
          opacity: 0.48,
          side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      ring.visible = false;
      this.telegraphRing = ring;

      this.group.add(torso, sash, head, wingL, wingR, wheel, ring);
    } else if (kind === 'armored' || kind === 'armored_dummy') {
      const torso = new THREE.Mesh(
        new THREE.BoxGeometry(this.radius * 1.4, this.height * 0.62, this.radius * 1.1),
        this.bodyMat,
      );
      torso.position.y = this.height * 0.52;
      torso.castShadow = true;
      const pauldrons = new THREE.Mesh(
        new THREE.BoxGeometry(this.radius * 2.05, 0.48, this.radius * 1.25),
        this.bodyMat,
      );
      pauldrons.position.y = this.height * 0.74;
      pauldrons.castShadow = true;
      const plateTrim = new THREE.Mesh(
        new THREE.BoxGeometry(this.radius * 1.48, 0.14, this.radius * 1.18),
        accentMat,
      );
      plateTrim.position.y = this.height * 0.62;
      const helm = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), this.bodyMat);
      helm.position.y = this.height * 0.92;
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.25), accentMat);
      eye.position.set(0, this.height * 0.92, 0.34);
      this.group.add(torso, pauldrons, plateTrim, helm, eye);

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
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.85, 6), this.bodyMat);
      body.position.y = 0.95;
      body.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), this.bodyMat);
      head.position.set(0, 1.7, 0.15);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.18), accentMat);
      visor.position.set(0, 1.72, 0.38);
      this.group.add(body, head, visor);
    } else if (kind === 'dummy') {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 2.0, 8), this.bodyMat);
      post.position.y = 1.0;
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.86, 1.15, 0.46), this.bodyMat);
      torso.position.y = 1.45;
      torso.castShadow = true;
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.5), accentMat);
      band.position.y = 1.45;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), this.bodyMat);
      head.position.y = 2.2;
      this.group.add(post, torso, band, head);
    } else {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.85, 6, 8), this.bodyMat);
      body.position.y = 0.95;
      body.castShadow = true;
      const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.11, 0.22), accentMat);
      eyes.position.set(0, 1.45, 0.34);
      this.group.add(body, eyes);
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

  public isTelegraphingNear(playerPos: THREE.Vector3): boolean {
    if (!this.isAlive || this.isDummy) return false;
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

    let dealt = rawAmount;
    let resisted = false;
    let adapted = false;
    let adaptationPct = 0;

    // World Cutting Slash ignores BOTH armor AND Boss Adaptation completely!
    if (source !== 'world_slash') {
      if (source === 'dismantle' && this.armor > 0) {
        dealt = Math.max(1, Math.round(dealt * (1 - this.armor)));
        resisted = this.armor >= 0.4;
      }

      if (this.isBoss) {
        const currentAdapt = this.adaptation.get(source) ?? 0;
        if (currentAdapt > 0) {
          dealt = Math.max(1, Math.round(dealt * (1 - currentAdapt)));
          adapted = true;
          adaptationPct = Math.round(currentAdapt * 100);
        }
        // Turn the Adaptation Wheel after taking hits from the same technique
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

    if (this.labelFillEl) {
      this.labelFillEl.style.width = `${Math.round((this.hp / this.maxHp) * 100)}%`;
    }

    if (this.hp <= 0) {
      this.isAlive = false;
      this.pinned = false;
      this.group.visible = false;
      if (this.labelEl) this.labelEl.style.display = 'none';
      if (this.isDummy) this.respawnTimer = 2.8;
      return { dealt, killed: true, resisted, adapted, adaptationPct };
    }
    return { dealt, killed: false, resisted, adapted, adaptationPct };
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    arenaHalfSize: number,
    onAttackPlayer: (dmg: number) => void,
  ): void {
    if (!this.isAlive) {
      if (this.isDummy && this.respawnTimer > 0) {
        this.respawnTimer -= dt;
        if (this.respawnTimer <= 0) {
          this.hp = this.maxHp;
          this.isAlive = true;
          this.position.copy(this.spawnOrigin);
          this.group.position.copy(this.position);
          this.group.visible = true;
          if (this.labelEl) this.labelEl.style.display = 'flex';
          if (this.labelFillEl) this.labelFillEl.style.width = '100%';
        }
      }
      return;
    }

    this.bobPhase += dt * (this.pinned ? 18 : 3.4);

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
    } else if (this.pinned) {
      this.bodyMat.emissive.setHex(0x4a0915);
    } else {
      this.bodyMat.emissive.setHex(0x000000);
    }

    if (!this.isDummy && !this.pinned) {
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
          if (this.kind === 'agile' && dist < 12) {
            this.position.x += -toPlayer.z * this.strafeSign * 3.1 * dt;
            this.position.z += toPlayer.x * this.strafeSign * 3.1 * dt;
          }
        } else if (this.attackTimer <= 0) {
          if (this.kind === 'armored' || this.kind === 'boss') {
            this.telegraphTimer = this.kind === 'boss' ? 0.58 : 0.68;
          } else {
            onAttackPlayer(this.stats.attackDamage);
            this.attackTimer = this.stats.attackCooldown;
          }
        }
      }

      const lim = arenaHalfSize - 1.5;
      this.position.x = Math.max(-lim, Math.min(lim, this.position.x));
      this.position.z = Math.max(-lim, Math.min(lim, this.position.z));
    }

    this.group.position.set(
      this.position.x + (this.pinned ? (Math.random() - 0.5) * 0.09 : 0),
      this.position.y + Math.sin(this.bobPhase) * (this.isDummy ? 0 : 0.04),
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
