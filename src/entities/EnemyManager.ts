import * as THREE from 'three';
import { Enemy, type EnemyKind, type EnemySpecialEvent } from './Enemy';

interface EnemyProjectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  life: number;
}

interface HazardPool {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  radius: number;
  damage: number;
  life: number;
  tickTimer: number;
}

const BOSS_ROTATION: EnemyKind[] = ['volcano_boss', 'soul_boss', 'forest_boss', 'boss'];

/**
 * Manages Wave Survival escalation (rotating across 4 Special-Grade Bosses every 3rd wave,
 * Finger Bearers, and Heavenly Restriction Assassins), enemy projectiles/lava pools,
 * and Sandbox Dojo spawners.
 */
export class EnemyManager {
  public readonly enemies: Enemy[] = [];
  private readonly projectiles: EnemyProjectile[] = [];
  private readonly hazards: HazardPool[] = [];
  private nextId = 1;
  private readonly labelsContainer: HTMLElement | null;

  public wave = 1;
  private awaitingVow = false;
  private waveDelayTimer = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.labelsContainer = document.getElementById('world-labels');
  }

  public spawn(kind: EnemyKind, pos: THREE.Vector3, hpScale = 1): Enemy {
    const enemy = new Enemy(`curse_${this.nextId++}`, kind, pos, this.labelsContainer, hpScale);
    this.enemies.push(enemy);
    this.scene.add(enemy.group);
    return enemy;
  }

  public spawnInFront(kind: EnemyKind, playerPos: THREE.Vector3, forward: THREE.Vector3, dist = 9): Enemy {
    const pos = playerPos.clone().addScaledVector(forward, dist);
    pos.y = 0;
    pos.x = pos.x + (Math.random() - 0.5) * 3.5;
    pos.z = pos.z + (Math.random() - 0.5) * 3.5;
    return this.spawn(kind, pos);
  }

  public hasLivingBoss(): boolean {
    return this.enemies.some((e) => e.isAlive && e.isBoss);
  }

  public clearAll(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.group);
      e.dispose();
    }
    this.enemies.length = 0;
    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
      p.mesh.geometry.dispose();
      (p.mesh.material as THREE.Material).dispose();
    }
    this.projectiles.length = 0;
    for (const h of this.hazards) {
      this.scene.remove(h.mesh);
      h.mesh.geometry.dispose();
      (h.mesh.material as THREE.Material).dispose();
    }
    this.hazards.length = 0;
    this.waveDelayTimer = 0;
    this.awaitingVow = false;
  }

  public clearLiveNonDummies(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.isDummy) {
        this.scene.remove(e.group);
        e.dispose();
        this.enemies.splice(i, 1);
      }
    }
  }

  public setupSandbox(): void {
    this.clearAll();
    this.wave = 0;
    this.spawn('armored_dummy', new THREE.Vector3(0, 0, -0.4));
    this.spawn('dummy', new THREE.Vector3(-6.2, 0, -7.8));
    this.spawn('armored_dummy', new THREE.Vector3(6.2, 0, -7.8));
    this.spawn('dummy', new THREE.Vector3(0, 0, -15.5));
  }

  public startWaveSurvival(playerPos = new THREE.Vector3()): void {
    this.clearAll();
    this.wave = 1;
    this.awaitingVow = false;
    this.spawnWave(1, playerPos, false);
  }

  public startNextWaveAfterVow(playerPos = new THREE.Vector3(), isInfinite = false): void {
    this.awaitingVow = false;
    this.wave++;
    this.spawnWave(this.wave, playerPos, isInfinite);
  }

  public static getBossKindForWave(waveNum: number): EnemyKind {
    const idx = Math.max(0, Math.floor(waveNum / 3) - 1) % BOSS_ROTATION.length;
    return BOSS_ROTATION[idx];
  }

  private spawnWave(waveNum: number, centerPos: THREE.Vector3, isInfinite: boolean): void {
    const isBossWave = waveNum % 3 === 0;
    const place = (kind: EnemyKind, idx: number, total: number, radius: number, hpScale = 1) => {
      const angle = (idx / Math.max(1, total)) * Math.PI * 2 + Math.random() * 0.4;
      const pos = new THREE.Vector3(
        centerPos.x + Math.cos(angle) * radius,
        0,
        centerPos.z + Math.sin(angle) * radius - (isInfinite ? 0 : 4),
      );
      if (!isInfinite) {
        pos.x = Math.max(-28, Math.min(28, pos.x));
        pos.z = Math.max(-28, Math.min(28, pos.z));
      }
      this.spawn(kind, pos, hpScale);
    };

    if (isBossWave) {
      const bossScale = 1 + (Math.floor(waveNum / 3) - 1) * 0.3;
      const bossKind = EnemyManager.getBossKindForWave(waveNum);
      this.spawn(bossKind, new THREE.Vector3(centerPos.x, 0, centerPos.z - 18), bossScale);
      place('finger_bearer', 0, 2, 19);
      place('agile', 1, 2, 17);
      return;
    }

    const gruntCount = 3 + Math.min(5, waveNum);
    const armoredCount = Math.min(3, Math.ceil(waveNum * 0.5));
    const agileCount = waveNum >= 2 ? Math.min(3, waveNum - 1) : 0;
    const fingerCount = waveNum >= 2 ? Math.min(2, Math.floor(waveNum / 2)) : 0;
    const speedsterCount = waveNum >= 3 ? 1 : 0;

    for (let i = 0; i < gruntCount; i++) place('grunt', i, gruntCount, 16 + Math.random() * 6);
    for (let i = 0; i < armoredCount; i++) place('armored', i, armoredCount, 20 + Math.random() * 4);
    for (let i = 0; i < agileCount; i++) place('agile', i, agileCount, 18 + Math.random() * 5);
    for (let i = 0; i < fingerCount; i++) place('finger_bearer', i, fingerCount, 22 + Math.random() * 4);
    for (let i = 0; i < speedsterCount; i++) place('speedster', i, speedsterCount, 19);
  }

  private spawnProjectile(origin: THREE.Vector3, dir: THREE.Vector3, damage: number, colorHex: number): void {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 10, 10),
      new THREE.MeshBasicMaterial({ color: colorHex }),
    );
    mesh.position.copy(origin);
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      pos: origin.clone(),
      vel: dir.clone().normalize().multiplyScalar(22),
      damage,
      life: 2.8,
    });
  }

  private spawnHazardPool(origin: THREE.Vector3, damage: number, colorHex: number): void {
    const mesh = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 24),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.58,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(origin.x, 0.06, origin.z);
    this.scene.add(mesh);
    this.hazards.push({
      mesh,
      pos: origin.clone().setY(0),
      radius: 3.4,
      damage,
      life: 6.0,
      tickTimer: 0.35,
    });
  }

  public isEnemyStrikingNear(playerPos: THREE.Vector3): boolean {
    return this.enemies.some((e) => e.isTelegraphingNear(playerPos));
  }

  public update(
    dt: number,
    mode: 'survival' | 'sandbox' | 'menu',
    playerPos: THREE.Vector3,
    arenaHalfSize: number,
    onAttackPlayer: (dmg: number) => void,
    onWaveCleared: (clearedWave: number) => void,
    isInfiniteArena = false,
    onEnemyDomain?: (ev: EnemySpecialEvent) => void,
    onEnemyDied?: (enemy: Enemy) => void,
    playerSimpleDomainActive = false,
  ): void {
    let livingNonDummies = 0;
    const handleSpecial = (ev: EnemySpecialEvent) => {
      if (ev.type === 'projectile' && ev.direction) {
        this.spawnProjectile(ev.origin, ev.direction, ev.damage, ev.colorHex);
      } else if (ev.type === 'hazard_pool') {
        this.spawnHazardPool(ev.origin, ev.damage, ev.colorHex);
      } else if (ev.type === 'summon_adds') {
        if (this.enemies.length < 14) {
          this.spawn('agile', ev.origin.clone().add(new THREE.Vector3(2.8, 0, 1.5)));
          this.spawn('agile', ev.origin.clone().add(new THREE.Vector3(-2.8, 0, -1.5)));
        }
      } else if (ev.type === 'enemy_domain') {
        onEnemyDomain?.(ev);
      }
    };

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const wasAlive = e.isAlive;
      e.update(dt, playerPos, arenaHalfSize, onAttackPlayer, isInfiniteArena, handleSpecial);
      if (wasAlive && !e.isAlive) onEnemyDied?.(e);
      if (e.isAlive && !e.isDummy) livingNonDummies++;
      if (e.isReadyToRemove()) {
        this.scene.remove(e.group);
        e.dispose();
        this.enemies.splice(i, 1);
      }
    }

    // Update ranged enemy cursed blasts (Simple Domain deflects them!)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      const dist = Math.hypot(p.pos.x - playerPos.x, p.pos.z - playerPos.z);
      let remove = p.life <= 0;
      if (!remove && playerSimpleDomainActive && dist <= 6.0) {
        // Deflected cleanly by Simple Domain!
        remove = true;
      } else if (!remove && dist <= 1.25 && Math.abs(p.pos.y - (playerPos.y + 1.1)) <= 1.6) {
        onAttackPlayer(p.damage);
        remove = true;
      }
      if (remove) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.projectiles.splice(i, 1);
      }
    }

    // Update burning lava / root hazard pools (airborne Gojo flies safely above them!)
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.life -= dt;
      h.tickTimer -= dt;
      if (h.tickTimer <= 0 && playerPos.y < 1.2) {
        const dist = Math.hypot(playerPos.x - h.pos.x, playerPos.z - h.pos.z);
        if (dist <= h.radius) {
          onAttackPlayer(Math.round(h.damage * 0.55));
          h.tickTimer = 0.75;
        }
      }
      if (h.mesh.material instanceof THREE.MeshBasicMaterial) {
        h.mesh.material.opacity = Math.min(0.6, h.life * 0.25);
      }
      if (h.life <= 0) {
        this.scene.remove(h.mesh);
        h.mesh.geometry.dispose();
        (h.mesh.material as THREE.Material).dispose();
        this.hazards.splice(i, 1);
      }
    }

    if (mode === 'survival' && !this.awaitingVow) {
      if (livingNonDummies === 0) {
        this.waveDelayTimer += dt;
        if (this.waveDelayTimer >= 0.9) {
          this.waveDelayTimer = 0;
          this.awaitingVow = true;
          onWaveCleared(this.wave);
        }
      }
    }
  }

  public projectLabels(camera: THREE.PerspectiveCamera, width: number, height: number): void {
    for (const e of this.enemies) {
      e.projectLabel(camera, width, height);
    }
  }
}
